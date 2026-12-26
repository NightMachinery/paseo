// YPaseo fork: see YPASEO.md. Speaks text on this Mac for `say:` links and gloss blocks
// (packages/app/src/ypaseo/speech). It goes through Apple's own osascript because newer macOS
// releases show Siri voices only to Apple's binaries: neither Chromium's speechSynthesis nor an
// AVSpeechSynthesizer in this process finds them. On other systems the renderer speaks itself.
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

export const SPEAK_COMMAND_NAME = "ypaseo_speak";
export const STOP_SPEAKING_COMMAND_NAME = "ypaseo_stop_speaking";
export const PREPARE_SPEECH_COMMAND_NAME = "ypaseo_prepare_speech";

export type SpeechOutcome = "done" | "stopped" | "no-voice" | "unsupported";
export type SpeechSpeed = "slow" | "natural";

const OSASCRIPT = "/usr/bin/osascript";
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
export const MAX_SPOKEN_LENGTH = 2000;
const IDLE_MS = 5 * 60_000;
const NO_VOICE = "no-voice";
// AVSpeechUtterance rates: 0 to 1, where 0.5 is natural speed.
const RATES: Record<SpeechSpeed, number> = { slow: 0.1, natural: 0.5 };

// One process stays warm between presses, because loading a voice takes most of a second. It reads
// one JSON command per line (`{id, text, language, rate}`, `{prepare: language}` or `{stop: true}`)
// and prints one JSON event per line. The text never reaches a shell or an argument list. It picks
// the best installed voice: Siri, premium, enhanced, compact Siri, then the basic ones.
// `poll` is there because a blocking read would stall the run loop the speech needs.
const HELPER_SCRIPT = `
ObjC.import("AVFoundation");
ObjC.import("Foundation");
ObjC.bindFunction("poll", ["int", ["void *", "unsigned int", "int"]]);
const input = $.NSFileHandle.fileHandleWithStandardInput;
const output = $.NSFileHandle.fileHandleWithStandardOutput;
const pollRequest = $.NSData.alloc.initWithBase64EncodedStringOptions("AAAAAAEAAAA=", 0); // fd 0, POLLIN
const pollState = $.NSMutableData.dataWithLength(8);
const voices = {};
let buffer = $.NSMutableData.alloc.init;
let closed = false;
let current = null;
let started = false;

const spin = (s) => $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s));
function emit(event) {
  output.writeData($(JSON.stringify(event) + "\\n").dataUsingEncoding($.NSUTF8StringEncoding));
}
function hasInput(ms) {
  pollState.setData(pollRequest);
  return $.poll(pollState.mutableBytes, 1, ms) > 0;
}
function readCommands() {
  const chunk = input.availableData;
  if (Number(chunk.length) === 0) {
    closed = true;
    return [];
  }
  buffer.appendData(chunk);
  const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(buffer, $.NSUTF8StringEncoding));
  if (text === undefined || !text.includes("\\n")) return [];
  const lines = text.split("\\n");
  buffer = $(lines.pop()).dataUsingEncoding($.NSUTF8StringEncoding).mutableCopy;
  return lines.filter(Boolean).map((line) => JSON.parse(line));
}
function score(id, quality) {
  if (id.includes(".siri.natural.")) return 5;
  if (quality > 1) return quality;
  if (id.includes("siri_")) return 1.5;
  return id.includes("eloquence") ? 0 : 1;
}
function findVoice(language) {
  const wanted = language.toLowerCase();
  const primary = wanted.split("-")[0];
  const installed = $.AVSpeechSynthesisVoice.speechVoices;
  const found = [];
  for (let i = 0; i < installed.count; i++) {
    const voice = installed.objectAtIndex(i);
    const lang = ObjC.unwrap(voice.language).toLowerCase();
    const id = ObjC.unwrap(voice.identifier);
    if (lang.split("-")[0] !== primary) continue;
    found.push({ voice, id, exact: lang === wanted ? 1 : 0, score: score(id, Number(voice.quality)) });
  }
  found.sort((a, b) => b.exact - a.exact || b.score - a.score || (a.id < b.id ? -1 : 1));
  return found.length ? found[0].voice : null;
}
function voiceFor(language) {
  if (voices[language] === undefined) voices[language] = findVoice(language);
  return voices[language];
}
function utteranceOf(text, voice, rate, volume) {
  const utterance = $.AVSpeechUtterance.speechUtteranceWithString(text);
  utterance.voice = voice;
  utterance.rate = rate;
  utterance.volume = volume;
  return utterance;
}
// Speaks one letter into memory, which loads the voice without using the sound output.
function prepare(language) {
  const voice = voiceFor(language);
  if (!voice) return;
  let received = false;
  const loader = $.AVSpeechSynthesizer.alloc.init;
  loader.writeUtteranceToBufferCallback(utteranceOf("a", voice, 0.5, 1), () => { received = true; });
  for (let i = 0; i < 300 && !received && !hasInput(0); i++) spin(0.01);
}
ObjC.registerSubclass({
  name: "PaseoSpeechEvents",
  protocols: ["AVSpeechSynthesizerDelegate"],
  methods: {
    "speechSynthesizer:willSpeakRangeOfSpeechString:utterance:": () => {
      if (current === null || started) return;
      started = true;
      emit({ id: current, event: "start" });
    },
  },
});
function run([volume]) {
  const synth = $.AVSpeechSynthesizer.alloc.init;
  const events = $.PaseoSpeechEvents.alloc.init;
  synth.delegate = events;
  const finish = (event) => {
    emit({ id: current, event });
    current = null;
  };
  while (!closed) {
    if (hasInput(current === null ? 60000 : 0)) {
      for (const command of readCommands()) {
        if (command.prepare) {
          if (current === null) prepare(command.prepare);
          continue;
        }
        if (current !== null) {
          synth.stopSpeakingAtBoundary(0);
          finish("stopped");
        }
        if (!command.text) continue;
        current = command.id;
        started = false;
        const voice = voiceFor(command.language);
        if (voice) synth.speakUtterance(utteranceOf(command.text, voice, command.rate, Number(volume)));
        else finish("${NO_VOICE}");
      }
    }
    if (current !== null) {
      spin(0.02);
      if (!synth.speaking) finish("done");
    }
  }
}
`;

export interface SpeechRequest {
  text: string;
  language: string;
  speed: SpeechSpeed;
}

export function parseSpeechRequest(args: Record<string, unknown> | undefined): SpeechRequest {
  const text = typeof args?.text === "string" ? args.text.trim() : "";
  if (!text) throw new Error("There is nothing to speak.");
  if (text.length > MAX_SPOKEN_LENGTH) throw new Error("The text is too long to speak.");
  const language = parseLanguage(args?.language);
  return { text, language, speed: args?.speed === "natural" ? "natural" : "slow" };
}

export function parseLanguage(value: unknown): string {
  if (typeof value !== "string" || !LANGUAGE_PATTERN.test(value)) {
    throw new Error("The language is not a valid tag.");
  }
  return value;
}

/** YPASEO_SPEECH_VOLUME (0 to 1) lets a test run in silence. */
function speechVolume(value = process.env.YPASEO_SPEECH_VOLUME): number {
  const volume = value?.trim() ? Number(value) : 1;
  return volume >= 0 && volume <= 1 ? volume : 1;
}

type SpawnHelper = () => ChildProcess;

const spawnHelper: SpawnHelper = () =>
  spawn(OSASCRIPT, ["-l", "JavaScript", "-e", HELPER_SCRIPT, String(speechVolume())], {
    stdio: ["pipe", "pipe", "pipe"],
  });

interface Session {
  id: number;
  resolve(outcome: SpeechOutcome): void;
  reject(error: Error): void;
}

/** One voice at a time: speaking stops what was being spoken. */
export function createSpeaker({
  platform = process.platform,
  start = spawnHelper,
  idleMs = IDLE_MS,
}: { platform?: NodeJS.Platform; start?: SpawnHelper; idleMs?: number } = {}) {
  let helper: ChildProcess | null = null;
  let session: Session | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let nextId = 1;

  function rest() {
    clearTimeout(idle);
    if (!helper) return;
    // Its input closing is what ends the helper, also when this app dies.
    idle = setTimeout(() => {
      helper?.stdin?.end();
      helper = null;
    }, idleMs);
    idle.unref();
  }

  function settle(id: number, finish: (session: Session) => void) {
    if (session?.id !== id) return;
    const settled = session;
    session = null;
    finish(settled);
    rest();
  }

  function onEvent(line: string) {
    const { id, event } = JSON.parse(line) as { id: number; event: string };
    if (event === "start") return;
    settle(id, ({ resolve }) => resolve(event as SpeechOutcome));
  }

  function startHelper(): ChildProcess {
    const child = start();
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
    createInterface({ input: child.stdout! }).on("line", onEvent);
    child.stdin?.on("error", () => {});
    const ended = (error: Error) => {
      if (helper !== child) return;
      helper = null;
      if (session) settle(session.id, ({ reject }) => reject(error));
    };
    child.on("error", ended);
    child.on("close", () =>
      ended(new Error(stderr.trim().split("\n")[0] || "macOS could not speak the text.")),
    );
    return child;
  }

  function send(command: Record<string, unknown>) {
    clearTimeout(idle);
    helper ??= startHelper();
    helper.stdin?.write(`${JSON.stringify(command)}\n`);
  }

  return {
    /** Starts the helper and loads the voice, silently, so the first press is not slow. */
    prepare(language: string): void {
      if (platform !== "darwin" || session) return;
      send({ prepare: language });
      rest();
    },
    speak({ text, language, speed }: SpeechRequest): Promise<SpeechOutcome> {
      if (platform !== "darwin") return Promise.resolve("unsupported");
      session?.resolve("stopped");
      return new Promise((resolve, reject) => {
        session = { id: nextId++, resolve, reject };
        send({ id: session.id, text, language, rate: RATES[speed] });
      });
    },
    stop(): void {
      if (!session) return;
      send({ stop: true });
      settle(session.id, ({ resolve }) => resolve("stopped"));
    },
  };
}

export function createSpeechCommandHandlers(): Record<string, DesktopCommandHandler> {
  const speaker = createSpeaker();
  return {
    [SPEAK_COMMAND_NAME]: (args) => speaker.speak(parseSpeechRequest(args)),
    [STOP_SPEAKING_COMMAND_NAME]: () => speaker.stop(),
    [PREPARE_SPEECH_COMMAND_NAME]: (args) => speaker.prepare(parseLanguage(args?.language)),
  };
}
