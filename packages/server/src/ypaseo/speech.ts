// YPaseo fork: see YPASEO.md. Reads text aloud into a sound file with macOS's `say`, or with a Siri
// voice, for clients that have no good voice of their own (docs/ypaseo-speech.md). Nothing is
// played on this machine.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { soundsOf, type Hearable } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import type { SessionInboundMessage, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type {
  GetSoundsRequest,
  ReadySounds,
  SoundText,
  SynthesizedSpeech,
  SynthesizeSpeechRequest,
} from "@getpaseo/protocol/ypaseo/speech";
import type { AgentManager } from "../server/agent/agent-manager.js";
import { resolvePaseoHome } from "../server/paseo-home.js";
import { createCardWatch } from "./card-watch.js";
import { withoutPadding } from "./m4a.js";
import { createSiriVoices, type SiriText, type SiriVoices } from "./siri-voice.js";
import { createSoundFiles, type SoundFiles } from "./sound-files.js";
import { createSpeechQueue, URGENCY, type Job, type Urgency } from "./speech-queue.js";

const MAX_TEXT_LENGTH = 2000;
/** Longer texts are made when somebody presses them. The voice cannot be interrupted. */
const MAX_LENGTH_AHEAD = 500;
const MAX_KEPT_BYTES = 300_000_000;
/** Part of every key. Raise it when the same text and voice give another sound: file format,
 * padding or speed. */
const SOUND_VERSION = 1;
const TIMEOUT_MS = 60_000;
/** Listing the voices takes `say` 0.2 s. A newly downloaded voice is noticed after this. */
const VOICES_TTL_MS = 5 * 60_000;
/** After a Siri voice failed, such as in a session without a screen, `say` speaks for this long. */
const SIRI_REST_MS = 5 * 60_000;
/** A sound that could not be made ahead is not tried again for this long. */
const FAILED_REST_MS = 10 * 60_000;
/** A chat's new cards get their sounds ahead for this long after an app last asked for one. */
const CHAT_WANTS_MS = 24 * 60 * 60_000;
/** An app that waits for sounds hears from this host after this time at the latest. */
const WAIT_MS = 20_000;
/** Once the first is ready, others may join it for this long, which saves requests. */
const GATHER_MS = 1000;
/** About 80 sounds. The app asks again for the rest. */
const MAX_ANSWER_BYTES = 1_000_000;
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

/** An app keeps a sound under this name of the voice, too (`voice` in protocol/ypaseo/speech.ts). */
const idOf = ({ name }: Voice) => `${name}#${SOUND_VERSION}`;

interface Wanted {
  text: string;
  language: string;
  slow: boolean;
  voice: Voice;
  key: string;
}

const keyOf = (voice: Voice, slow: boolean, text: string) =>
  JSON.stringify([idOf(voice), slow ? "slow" : "natural", text]);

export function createHostSpeech({
  run,
  files,
  siri,
  gatherMs = GATHER_MS,
  now = Date.now,
}: {
  run: RunSay;
  files: SoundFiles;
  siri?: SiriVoices;
  gatherMs?: number;
  now?: () => number;
}) {
  const enqueue = createSpeechQueue();
  const inFlight = new Map<string, { job: Job; made: Promise<{ voice: Voice; sound: Buffer }> }>();
  const failedUntil = new Map<string, number>();
  const chatsAskedAt = new Map<string, number>();
  let voices: { list: Promise<Voice[]>; until: number } | null = null;
  let siriVoices: Voice[] = [];
  let siriRestsUntil = 0;

  /** When macOS does not answer, those of last time: otherwise every sound would be out of date. */
  async function listSiriVoices(): Promise<Voice[]> {
    try {
      const list = (await siri?.list()) ?? [];
      siriVoices = list.map(({ id, language }) => ({
        name: id,
        language: language.toLowerCase(),
        siri: true,
      }));
    } catch {}
    return siriVoices;
  }

  function listVoices(): Promise<Voice[]> {
    if (voices && now() < voices.until) return voices.list;
    const said = run(["-v", "?"], "").then(parseVoices);
    const list = Promise.all([said, listSiriVoices()]).then((lists) => lists.flat());
    voices = { list, until: now() + VOICES_TTL_MS };
    list.catch(() => (voices = null));
    return list;
  }

  const rests = (voice: Voice) => voice.siri === true && now() < siriRestsUntil;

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

  /** Also tells which voice spoke in the end. Another one only steps in when somebody waits. */
  async function record(
    { voice, text, language, slow }: Wanted,
    { urgency }: Job,
    logger?: Logger,
  ): Promise<{ voice: Voice; sound: Buffer }> {
    const directory = await mkdtemp(join(tmpdir(), "paseo-speech-"));
    try {
      const file = join(directory, "speech.m4a");
      const siriText = { text, voice: voice.name, slow, path: file };
      if (voice.siri && !(await writeWithSiri(siriText, logger))) {
        const other = urgency === URGENCY.pressed ? await pick(language, false) : null;
        if (!other) throw new Error("The voice cannot speak this now");
        voice = other;
      }
      if (!voice.siri) {
        const rate = slow ? ["-r", String(SLOW_RATE)] : [];
        await run(["-v", voice.name, ...rate, ...FORMAT, "-o", file, "-f", "-"], text);
      }
      return { voice, sound: withoutPadding(await readFile(file)) };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** One sound for everybody who wants it, as early as the most urgent of them needs it. */
  function make(wanted: Wanted, urgency: Urgency, logger?: Logger) {
    const pending = inFlight.get(wanted.key);
    if (pending) {
      if (urgency < pending.job.urgency) pending.job.urgency = urgency;
      return pending.made;
    }
    const job: Job = { urgency };
    const made = enqueue(job, async () => {
      try {
        const { voice, sound } = await record(wanted, job, logger);
        await files
          .write(keyOf(voice, wanted.slow, wanted.text), sound)
          .catch((err) => logger?.warn({ err }, "Could not keep a sound"));
        return { voice, sound };
      } finally {
        inFlight.delete(wanted.key);
      }
    });
    inFlight.set(wanted.key, { job, made });
    return made;
  }

  async function makeAhead(wanted: Wanted, logger?: Logger): Promise<void> {
    await make(wanted, wanted.slow ? URGENCY.slow : URGENCY.natural, logger).catch(() => {});
    if (files.has(wanted.key) || rests(wanted.voice)) return;
    failedUntil.set(wanted.key, now() + FAILED_REST_MS);
  }

  function failed(key: string): boolean {
    const until = failedUntil.get(key);
    if (until !== undefined && now() >= until) failedUntil.delete(key);
    return failedUntil.has(key);
  }

  const isMissing = ({ key, voice }: Wanted) => !files.has(key) && !failed(key) && !rests(voice);

  /** Null when this host never makes that sound ahead. */
  async function toWanted({ text: written, language, speed }: SoundText): Promise<Wanted | null> {
    const text = withoutSpeechCommands(written).trim();
    // Even while the best voice rests: what another one says would soon be out of date.
    const voice = await pick(language, true);
    if (!voice || !text || text.length > MAX_LENGTH_AHEAD) return null;
    const slow = speed === "slow";
    return { text, language, slow, voice, key: keyOf(voice, slow, text) };
  }

  async function readReady(wanted: readonly (Wanted | null)[]): Promise<ReadySounds["sounds"]> {
    const ready: ReadySounds["sounds"] = [];
    let bytes = 0;
    for (const [index, each] of wanted.entries()) {
      if (bytes >= MAX_ANSWER_BYTES) break;
      if (!each || failed(each.key)) {
        ready.push({ index, audio: null });
        continue;
      }
      const sound = await files.read(each.key);
      if (!sound) continue;
      bytes += sound.length;
      ready.push({ index, audio: sound.toString("base64"), voice: idOf(each.voice) });
    }
    return ready;
  }

  function noteChat(agentId: string | undefined) {
    if (agentId) chatsAskedAt.set(agentId, now());
  }

  return {
    async synthesize(
      { text: written, language, speed, background, agentId }: SynthesizeSpeechRequest,
      logger?: Logger,
    ): Promise<SynthesizedSpeech> {
      noteChat(agentId);
      const text = withoutSpeechCommands(written).trim();
      if (!text) throw new Error("There is nothing to speak");
      if (text.length > MAX_TEXT_LENGTH) throw new Error("The text is too long to speak");
      const voice = await pick(language);
      if (!voice) return NO_VOICE;
      const slow = speed === "slow";
      const key = keyOf(voice, slow, text);
      const kept = await files.read(key).catch(() => null);
      const urgency = background ? URGENCY.slow : URGENCY.pressed;
      const spoken = kept
        ? { voice, sound: kept }
        : await make({ text, language, slow, voice, key }, urgency, logger);
      return {
        audio: spoken.sound.toString("base64"),
        mimeType: "audio/mp4",
        voice: idOf(spoken.voice),
      };
    },

    /** Answers with what is ready, and waits for the first sound when nothing is. */
    async getSounds(
      { agentId, sounds, languages }: GetSoundsRequest,
      logger?: Logger,
    ): Promise<ReadySounds> {
      noteChat(agentId);
      await files.load();
      const known = await Promise.all(
        languages.map(async (language) => {
          const voice = await pick(language, true);
          return { language, voice: voice && idOf(voice) };
        }),
      );
      const wanted = await Promise.all(sounds.map(toWanted));
      const making = wanted
        .filter((each) => each !== null)
        .filter(isMissing)
        .map((each) => makeAhead(each, logger));
      const ready = await readReady(wanted);
      if (ready.length > 0 || making.length === 0) return { voices: known, sounds: ready };
      await Promise.race([...making, delay(WAIT_MS, undefined, { ref: false })]);
      await Promise.race([Promise.all(making), delay(gatherMs, undefined, { ref: false })]);
      return { voices: known, sounds: await readReady(wanted) };
    },

    /** Whether an app that has this chat open plays its sounds. */
    wants(agentId: string): boolean {
      return now() - (chatsAskedAt.get(agentId) ?? -Infinity) < CHAT_WANTS_MS;
    },

    /** Makes the sounds of a card before anybody asks for them. */
    async prepare(card: readonly Hearable[], logger?: Logger): Promise<void> {
      await files.load();
      const wanted = await Promise.all(soundsOf(card).map(toWanted));
      const missing = wanted.filter((each) => each !== null).filter(isMissing);
      await Promise.all(missing.map((each) => makeAhead(each, logger)));
    },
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

let created: ReturnType<typeof createHostSpeech> | null = null;
const hostSpeech = () =>
  (created ??= createHostSpeech({
    run: runSay,
    // Off in the browser tests, which must not slow down the voice somebody is listening to.
    siri: process.env.YPASEO_SIRI_VOICES === "off" ? undefined : createSiriVoices(),
    files: createSoundFiles({
      directory: join(resolvePaseoHome(), "cache", "ypaseo-sounds"),
      maxBytes: MAX_KEPT_BYTES,
    }),
  }));

export const hostCanSpeak = process.platform === "darwin";

export async function synthesizeSpeechRequest(
  msg: Extract<SessionInboundMessage, { type: "speech.synthesize_text.request" }>,
  logger: Logger,
): Promise<SessionOutboundMessage> {
  if (!hostCanSpeak) throw new Error("This host cannot speak");
  const speech = await hostSpeech().synthesize(msg, logger);
  return {
    type: "speech.synthesize_text.response",
    payload: { requestId: msg.requestId, ...speech },
  };
}

export async function getSoundsRequest(
  msg: Extract<SessionInboundMessage, { type: "speech.get_sounds.request" }>,
  logger: Logger,
): Promise<SessionOutboundMessage> {
  if (!hostCanSpeak) throw new Error("This host cannot speak");
  const ready = await hostSpeech().getSounds(msg, logger);
  return { type: "speech.get_sounds.response", payload: { requestId: msg.requestId, ...ready } };
}

/** From now on, a new card gets its sounds while the rest of the reply is still being written. */
export function prepareSoundsOfCards(agents: AgentManager, logger: Logger): void {
  if (!hostCanSpeak) return;
  const watch = createCardWatch({
    wants: (agentId) => created?.wants(agentId) ?? false,
    onCard: (card) =>
      void hostSpeech()
        .prepare(card, logger)
        .catch((err) => logger.warn({ err }, "Could not prepare the sounds of a card")),
  });
  agents.subscribe(watch, { replayState: false });
}
