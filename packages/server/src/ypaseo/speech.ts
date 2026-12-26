// YPaseo fork: see YPASEO.md. Reads text aloud into a sound file with macOS's `say`, for clients
// that have no good voice of their own (docs/ypaseo-speech.md). Nothing is played on this machine.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withoutPadding } from "./m4a.js";
import type { SessionInboundMessage, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { SynthesizedSpeech, SynthesizeSpeechRequest } from "@getpaseo/protocol/ypaseo/speech";

const MAX_TEXT_LENGTH = 2000;
const CACHE_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
/** Listing the voices takes `say` 0.2 s. A newly downloaded voice is noticed after this. */
const VOICES_TTL_MS = 5 * 60_000;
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

interface Voice {
  name: string;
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

function quality({ name }: Voice): number {
  if (name.includes("(Premium)")) return 3;
  if (name.includes("(Enhanced)")) return 2;
  // `Eddy (German (Germany))` and its like exist in every language and sound mechanical.
  if (NOVELTY.has(name)) return -1;
  return name.includes("(") ? 0 : 1;
}

/** The best voice for a BCP-47 tag: its own region first, then any other of the language. */
export function pickVoice(voices: readonly Voice[], tag: string): string | null {
  const wanted = tag.toLowerCase();
  const [language] = wanted.split("-");
  const matching = voices.filter((voice) => voice.language.split("-")[0] === language);
  const sameRegion = matching.filter((voice) => voice.language === wanted);
  const candidates = wanted.includes("-") && sameRegion.length > 0 ? sameRegion : matching;
  return candidates.toSorted((a, b) => quality(b) - quality(a))[0]?.name ?? null;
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
  cacheBytes = CACHE_BYTES,
  now = Date.now,
}: {
  run: RunSay;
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

  function listVoices(): Promise<Voice[]> {
    if (voices && now() < voices.until) return voices.list;
    const list = run(["-v", "?"], "").then(parseVoices);
    voices = { list, until: now() + VOICES_TTL_MS };
    list.catch(() => (voices = null));
    return list;
  }

  function remember(key: string, speech: SynthesizedSpeech) {
    cache.set(key, speech);
    cachedBytes += speech.audio?.length ?? 0;
    for (const [oldest, { audio }] of cache) {
      if (cachedBytes <= cacheBytes) break;
      cache.delete(oldest);
      cachedBytes -= audio?.length ?? 0;
    }
  }

  async function record(voice: string, text: string, slow: boolean): Promise<SynthesizedSpeech> {
    const directory = await mkdtemp(join(tmpdir(), "paseo-speech-"));
    try {
      const file = join(directory, "speech.m4a");
      const rate = slow ? ["-r", String(SLOW_RATE)] : [];
      await run(["-v", voice, ...rate, ...FORMAT, "-o", file, "-f", "-"], text);
      const sound = withoutPadding(await readFile(file));
      return { audio: sound.toString("base64"), mimeType: "audio/mp4" };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  return async function synthesize(request: SynthesizeSpeechRequest): Promise<SynthesizedSpeech> {
    const { language, speed, background = false } = request;
    const text = withoutSpeechCommands(request.text).trim();
    if (!text) throw new Error("There is nothing to speak");
    if (text.length > MAX_TEXT_LENGTH) throw new Error("The text is too long to speak");
    const voice = pickVoice(await listVoices(), language);
    if (!voice) return NO_VOICE;
    const key = JSON.stringify([voice, speed, text]);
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
    const speech = queue.run(job, () => record(voice, text, speed === "slow"));
    inFlight.set(key, { job, speech });
    try {
      const made = await speech;
      remember(key, made);
      return made;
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

const synthesize = createHostSpeech({ run: runSay });

export const hostCanSpeak = process.platform === "darwin";

export async function synthesizeSpeechRequest(
  msg: Extract<SessionInboundMessage, { type: "speech.synthesize_text.request" }>,
): Promise<SessionOutboundMessage> {
  if (!hostCanSpeak) throw new Error("This host cannot speak");
  const speech = await synthesize(msg);
  return {
    type: "speech.synthesize_text.response",
    payload: { requestId: msg.requestId, ...speech },
  };
}
