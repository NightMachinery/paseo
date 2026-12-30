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
// Nothing cancels a text the voice has begun, at 8 ms per letter, and the next one waits for it.
// When a longer one than this is stopped, a new helper is ready sooner (0.7 s).
const RESTART_LENGTH = 200;
// A helper can hang inside macOS: one did when osascript let go of a synthesizer during a callback.
// The helper itself gives up after 20 s, unless it hangs.
const START_MS = 25_000;
// AVSpeechUtterance rates: 0 to 1, where 0.5 is natural speed. A natural Siri voice stays clear at
// the slowest one, so there the helper takes 0 for slow, as the host does.
const RATES: Record<SpeechSpeed, number> = { slow: 0.1, natural: 0.5 };

// One process stays warm between presses, because loading a voice takes most of a second. It reads
// one JSON command per line (`{id, text, language, rate}`, `{prepare: language}` or `{stop: true}`)
// and prints one JSON event per line. The text never reaches a shell or an argument list. It picks
// the best installed voice: Siri, premium, enhanced, compact Siri, then the basic ones.
// `poll` is there because a blocking read would stall the run loop the speech needs.
// Never use speakUtterance here: with a "natural" Siri voice, macOS 27.3 reports the end as soon as
// the sound is computed and stops the output 2.4 seconds later, in the middle of a sentence. So the
// voice writes its sound into buffers, and they are played here as they come. That also starts sooner.
// `ypaseo-speech.local.test.ts` checks it with the voices of this Mac.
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
const prepared = {};
let writing = false;
let quietSince = 0;
let job = null; // the text that is spoken: {id, text, voice, rate, begun, written, playing, ...}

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
ObjC.registerSubclass({
  name: "PaseoSpeechEvents",
  protocols: ["AVSpeechSynthesizerDelegate"],
  methods: {
    "speechSynthesizer:didFinishSpeechUtterance:": () => {
      writing = false;
      if (job && job.begun) job.written = true;
    },
  },
});
// One synthesizer for everything: each new one loads its own copy of a Siri voice, about 280 MB.
const synth = $.AVSpeechSynthesizer.alloc.init;
const events = $.PaseoSpeechEvents.alloc.init;
synth.delegate = events;

// Nothing cancels a text that is being written, and a second one at the same time loses parts of
// both. So they are written one after the other, and what is written for a stopped job is dropped.
function write(text, voice, rate, onBuffer) {
  const utterance = $.AVSpeechUtterance.speechUtteranceWithString(text);
  utterance.voice = voice;
  const natural = ObjC.unwrap(voice.identifier).includes(".siri.natural.");
  utterance.rate = natural && rate === ${RATES.slow} ? 0 : rate;
  writing = true;
  quietSince = Date.now();
  synth.writeUtteranceToBufferCallback(utterance, (buffer) => {
    quietSince = Date.now();
    if (onBuffer) onBuffer(buffer);
  });
}
// One letter loads the voice, without using the sound output.
function prepare(language) {
  const voice = voiceFor(language);
  if (!voice || prepared[language] || writing) return;
  prepared[language] = true;
  write("a", voice, 0.5);
}
function begin(mine, volume) {
  mine.begun = true;
  const engine = (mine.engine = $.AVAudioEngine.alloc.init);
  const player = (mine.player = $.AVAudioPlayerNode.alloc.init);
  engine.attachNode(player);
  write(mine.text, mine.voice, mine.rate, (buffer) => {
    if (job !== mine) return;
    try { // what is thrown here would crash osascript
      const count = Number(buffer.frameLength);
      if (!count) return;
      if (!mine.hz) {
        mine.hz = Number(buffer.format.sampleRate);
        engine.connectToFormat(player, engine.mainMixerNode, buffer.format);
        engine.mainMixerNode.outputVolume = volume;
      }
      // As a plain call, a missing handler becomes a block that crashes.
      player.performSelectorWithObjectWithObject("scheduleBuffer:completionHandler:", buffer, $());
      // On a busy Mac the queue can run dry, and the player's clock goes on meanwhile.
      mine.frames = (mine.playing ? Math.max(mine.frames, played(mine)) : mine.frames) + count;
    } catch (error) {
      mine.problem = String(error);
    }
  });
}
function played({ player }) {
  const now = player.lastRenderTime;
  const time = now.isNil() ? now : player.playerTimeForNodeTime(now);
  return time.isNil() ? 0 : Number(time.sampleTime);
}
function finish(event) {
  const { id, engine, player } = job;
  job = null;
  if (engine) {
    player.stop;
    engine.stop;
  }
  emit({ id, event });
}
// Writes the job when its turn has come, plays what is written, and tells when it is over.
function follow(volume) {
  if (!job.begun) {
    if (!writing) begin(job, volume);
    return;
  }
  const { engine, frames, hz } = job;
  if (job.problem) throw new Error(job.problem);
  if (!job.playing && frames && (job.written || frames > hz / 4)) {
    const error = $();
    if (!engine.startAndReturnError(error)) throw new Error(ObjC.unwrap(error.localizedDescription));
    job.player.play;
    job.playing = true;
    job.tail = Number(engine.outputNode.presentationLatency) * hz; // long for Bluetooth
    emit({ id: job.id, event: "start" });
  }
  const over = job.written && (!frames || played(job) >= frames + job.tail);
  if (over || (job.playing && !engine.running)) finish("done"); // or the output device changed
}
function run([volume]) {
  while (!closed) {
    if (hasInput(job === null && !writing ? 60000 : 0)) {
      for (const command of readCommands()) {
        if (command.prepare) {
          prepare(command.prepare);
          continue;
        }
        if (job !== null) finish("stopped");
        if (!command.text) continue;
        const voice = voiceFor(command.language);
        if (voice) job = { ...command, voice, frames: 0, hz: 0 };
        else emit({ id: command.id, event: "${NO_VOICE}" });
      }
    }
    if (job !== null) follow(Number(volume));
    if (job !== null || writing) spin(0.02);
    if (writing && Date.now() - quietSince > 20000) throw new Error("The voice does not answer.");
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
  request: SpeechRequest;
  resolve(outcome: SpeechOutcome): void;
  reject(error: Error): void;
}

/** One voice at a time: speaking stops what was being spoken. */
export function createSpeaker({
  platform = process.platform,
  start = spawnHelper,
  idleMs = IDLE_MS,
  startMs = START_MS,
}: {
  platform?: NodeJS.Platform;
  start?: SpawnHelper;
  idleMs?: number;
  startMs?: number;
} = {}) {
  let helper: ChildProcess | null = null;
  let session: Session | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let late: ReturnType<typeof setTimeout> | undefined;
  let nextId = 1;

  function rest() {
    clearTimeout(idle);
    if (!helper) return;
    idle = setTimeout(endHelper, idleMs);
    idle.unref();
  }

  function settle(id: number, finish: (session: Session) => void) {
    if (session?.id !== id) return;
    const settled = session;
    session = null;
    clearTimeout(late);
    finish(settled);
    rest();
  }

  function onEvent(line: string) {
    const { id, event } = JSON.parse(line) as { id: number; event: string };
    if (event === "start") {
      if (session?.id === id) clearTimeout(late);
      return;
    }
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

  /** A helper also ends when its input closes, as when this app dies, but not one that hangs. */
  function endHelper() {
    const ended = helper;
    helper = null;
    ended?.kill();
  }

  /** Ends the helper if it would be busy with this text for long. */
  function abandon({ request }: Session): boolean {
    if (request.text.length <= RESTART_LENGTH) return false;
    endHelper();
    return true;
  }

  function expectStart({ id }: Session) {
    clearTimeout(late);
    late = setTimeout(() => {
      endHelper();
      settle(id, ({ reject }) => reject(new Error("macOS did not start speaking.")));
    }, startMs);
    late.unref();
  }

  return {
    /** Starts the helper and loads the voice, silently, so the first press is not slow. */
    prepare(language: string): void {
      if (platform !== "darwin" || session) return;
      send({ prepare: language });
      rest();
    },
    speak(request: SpeechRequest): Promise<SpeechOutcome> {
      if (platform !== "darwin") return Promise.resolve("unsupported");
      if (session) {
        abandon(session);
        session.resolve("stopped");
      }
      const { text, language, speed } = request;
      return new Promise((resolve, reject) => {
        session = { id: nextId++, request, resolve, reject };
        send({ id: session.id, text, language, rate: RATES[speed] });
        expectStart(session);
      });
    },
    stop(): void {
      if (!session) return;
      send(abandon(session) ? { prepare: session.request.language } : { stop: true });
      settle(session.id, ({ resolve }) => resolve("stopped"));
    },
    /** For when the app quits. */
    end: endHelper,
  };
}

export function createSpeechCommandHandlers(): Record<string, DesktopCommandHandler> {
  const speaker = createSpeaker();
  process.once("exit", speaker.end);
  return {
    [SPEAK_COMMAND_NAME]: (args) => speaker.speak(parseSpeechRequest(args)),
    [STOP_SPEAKING_COMMAND_NAME]: () => speaker.stop(),
    [PREPARE_SPEECH_COMMAND_NAME]: (args) => speaker.prepare(parseLanguage(args?.language)),
  };
}
