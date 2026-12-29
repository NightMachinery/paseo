// YPaseo fork: see YPASEO.md. Reads text aloud into a sound file with macOS's `say`, or with a Siri
// voice, for clients that have no good voice of their own (docs/ypaseo-speech.md). Nothing is
// played on this machine.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withoutPadding } from "./m4a.js";
import { createSiriVoices, type SiriText, type SiriVoices } from "./siri-voice.js";
import type { SessionInboundMessage, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { SynthesizedSpeech, SynthesizeSpeechRequest } from "@getpaseo/protocol/ypaseo/speech";

const MAX_TEXT_LENGTH = 2000;
const CACHE_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
/** Listing the voices takes `say` 0.2 s. A newly downloaded voice is noticed after this. */
const VOICES_TTL_MS = 5 * 60_000;
/** After a Siri voice failed, such as in a session without a screen, `say` speaks for this long. */
const SIRI_REST_MS = 5 * 60_000;
/** One more than background work may use, so a press never waits for a whole background sentence. */
const PARALLEL = 2;
const PARALLEL_BACKGROUND = 1;
/** Words per minute. This lasts 1.5 times as long as the natural speed, as on the desktop. */
const SLOW_RATE = 78;
// A quarter of the size of the default, which is uncompressed.
const FORMAT = ["--data-format=aac", "--bit-rate=32000"];
/** Joke voices and the ones from the 1980s, which `say` lists among the others. */
const NOVELTY = new Set(
  (
    "Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Fred,Good News,Jester,Junior,Kathy,Organ," +
    "Ralph,Superstar,Trinoids,Whisper,Wobble,Zarvox"
  ).split(","),
);
const NO_VOICE: SynthesizedSpeech = { audio: null, mimeType: null };

/** Runs `say` with this input and returns what it printed. */
export type RunSay = (args: string[], input: string) => Promise<string>;

interface Logger {
  warn(details: object, message: string): void;
}

interface Voice {
  /** What `say` calls it, or the identifier of a Siri voice. */
  name: string;
  siri?: boolean;
  /** Lowercase, such as `de-de`. */
  language: string;
}

/** Lines such as `Anna (Premium)      de_DE    # Hallo! Ich heiße Anna.` */
export function parseVoices(list: string): Voice[] {
  return list.split("\n").flatMap((line) => {
    const match = /^(.+?)\s+([a-z]{2,3}(?:[_-][A-Za-z0-9]+)*)\s+#/.exec(line);
    if (!match) return [];
    return [{ name: match[1]!, language: match[2]!.replace(/_/g, "-").toLowerCase() }];
  });
}

function quality({ name, siri }: Voice): number {
  if (siri) return 4;
  if (name.includes("(Premium)")) return 3;
  if (name.includes("(Enhanced)")) return 2;
  // `Eddy (German (Germany))` and its like exist in every language and sound mechanical.
  if (NOVELTY.has(name)) return -1;
  return name.includes("(") ? 0 : 1;
}

/** The best voice for a BCP-47 tag: its own region first, then any other of the language. */
export function pickVoice(voices: readonly Voice[], tag: string): Voice | null {
  const wanted = tag.toLowerCase();
  const [language] = wanted.split("-");
  const matching = voices.filter((voice) => voice.language.split("-")[0] === language);
  const sameRegion = matching.filter((voice) => voice.language === wanted);
  const candidates = wanted.includes("-") && sameRegion.length > 0 ? sameRegion : matching;
  return candidates.toSorted((a, b) => quality(b) - quality(a))[0] ?? null;
}

/** `say` obeys commands inside `[[ ]]`, such as `[[volm 1]]`. None may come from a chat. */
export function withoutSpeechCommands(text: string): string {
  return text.replace(/\[\[[\s\S]*?\]\]/g, " ").replace(/\[{2,}/g, "[");
}

interface Job {
  background: boolean;
  start: () => void;
}

/** Runs jobs a few at a time, those somebody waits for first. */
function createQueue() {
  const waiting: Job[] = [];
  let running = 0;
  function next() {
    const index = waiting.findIndex((job) => !job.background);
    const job = waiting[Math.max(index, 0)];
    if (!job || running >= (job.background ? PARALLEL_BACKGROUND : PARALLEL)) return;
    waiting.splice(waiting.indexOf(job), 1);
    running += 1;
    job.start();
    next();
  }
  return {
    next,
    run<T>(job: { background: boolean }, work: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const start = () => {
          void work()
            .then(resolve, reject)
            .finally(() => {
              running -= 1;
              next();
            });
        };
        waiting.push(Object.assign(job, { start }));
        next();
      });
    },
  };
}

export function createHostSpeech({
  run,
  siri,
  cacheBytes = CACHE_BYTES,
  now = Date.now,
}: {
  run: RunSay;
  siri?: SiriVoices;
  cacheBytes?: number;
  now?: () => number;
}) {
  const queue = createQueue();
  const cache = new Map<string, SynthesizedSpeech>();
  const inFlight = new Map<
    string,
    { job: { background: boolean }; speech: Promise<SynthesizedSpeech> }
  >();
  let cachedBytes = 0;
  let voices: { list: Promise<Voice[]>; until: number } | null = null;
  let siriRestsUntil = 0;

  async function listSiriVoices(): Promise<Voice[]> {
    const list = (await siri?.list().catch(() => [])) ?? [];
    return list.map(({ id, language }) => ({
      name: id,
      language: language.toLowerCase(),
      siri: true,
    }));
  }

  function listVoices(): Promise<Voice[]> {
    if (voices && now() < voices.until) return voices.list;
    const said = run(["-v", "?"], "").then(parseVoices);
    const list = Promise.all([said, listSiriVoices()]).then((lists) => lists.flat());
    voices = { list, until: now() + VOICES_TTL_MS };
    list.catch(() => (voices = null));
    return list;
  }

  function remember(key: string, speech: SynthesizedSpeech) {
    cachedBytes -= cache.get(key)?.audio?.length ?? 0;
    cache.set(key, speech);
    cachedBytes += speech.audio?.length ?? 0;
    for (const [oldest, { audio }] of cache) {
      if (cachedBytes <= cacheBytes) break;
      cache.delete(oldest);
      cachedBytes -= audio?.length ?? 0;
    }
  }

  async function pick(language: string, siriToo = now() >= siriRestsUntil): Promise<Voice | null> {
    const all = await listVoices();
    return pickVoice(siriToo ? all : all.filter((voice) => !voice.siri), language);
  }

  /** False when the Siri voice failed, or the text has no sound. */
  async function writeWithSiri(text: SiriText, logger?: Logger): Promise<boolean> {
    try {
      return await siri!.write(text);
    } catch (err) {
      logger?.warn({ err }, "A Siri voice failed, so `say` speaks for a while");
      siriRestsUntil = now() + SIRI_REST_MS;
      return false;
    }
  }

  /** Also tells which voice spoke in the end. */
  async function record(
    voice: Voice,
    { text, language, slow }: { text: string; language: string; slow: boolean },
    logger?: Logger,
  ): Promise<{ voice: Voice; speech: SynthesizedSpeech }> {
    const directory = await mkdtemp(join(tmpdir(), "paseo-speech-"));
    try {
      const file = join(directory, "speech.m4a");
      const siriText = { text, voice: voice.name, slow, path: file };
      if (voice.siri && !(await writeWithSiri(siriText, logger))) {
        const other = await pick(language, false);
        if (!other) throw new Error("The voice cannot speak this now");
        voice = other;
      }
      if (!voice.siri) {
        const rate = slow ? ["-r", String(SLOW_RATE)] : [];
        await run(["-v", voice.name, ...rate, ...FORMAT, "-o", file, "-f", "-"], text);
      }
      const sound = withoutPadding(await readFile(file));
      const speech = { audio: sound.toString("base64"), mimeType: "audio/mp4" } as const;
      return { voice, speech };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  return async function synthesize(
    request: SynthesizeSpeechRequest,
    logger?: Logger,
  ): Promise<SynthesizedSpeech> {
    const { language, speed, background = false } = request;
    const text = withoutSpeechCommands(request.text).trim();
    if (!text) throw new Error("There is nothing to speak");
    if (text.length > MAX_TEXT_LENGTH) throw new Error("The text is too long to speak");
    const voice = await pick(language);
    if (!voice) return NO_VOICE;
    const keyOf = ({ name }: Voice) => JSON.stringify([name, speed, text]);
    const key = keyOf(voice);
    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }
    const pending = inFlight.get(key);
    if (pending) {
      if (!background && pending.job.background) {
        pending.job.background = false;
        queue.next();
      }
      return pending.speech;
    }
    const job = { background };
    const speech = queue.run(job, async () => {
      const made = await record(voice, { text, language, slow: speed === "slow" }, logger);
      remember(keyOf(made.voice), made.speech);
      return made.speech;
    });
    inFlight.set(key, { job, speech });
    try {
      return await speech;
    } finally {
      inFlight.delete(key);
    }
  };
}

const runSay: RunSay = (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile("/usr/bin/say", args, { timeout: TIMEOUT_MS }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
    // `say` may end before it read its input. Its exit is the error worth reporting.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });

const synthesize = createHostSpeech({ run: runSay, siri: createSiriVoices() });

export const hostCanSpeak = process.platform === "darwin";

export async function synthesizeSpeechRequest(
  msg: Extract<SessionInboundMessage, { type: "speech.synthesize_text.request" }>,
  logger: Logger,
): Promise<SessionOutboundMessage> {
  if (!hostCanSpeak) throw new Error("This host cannot speak");
  const speech = await synthesize(msg, logger);
  return {
    type: "speech.synthesize_text.response",
    payload: { requestId: msg.requestId, ...speech },
  };
}
