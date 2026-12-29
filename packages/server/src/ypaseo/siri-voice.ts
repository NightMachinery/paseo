// YPaseo fork: see YPASEO.md. Reads text into sound files with the Siri voices of this Mac, which
// `say` leaves out (docs/ypaseo-speech.md). It goes through Apple's own osascript, because macOS
// shows these voices only to Apple's programs.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

const OSASCRIPT = "/usr/bin/osascript";
const LIST_TIMEOUT_MS = 10_000;
const WRITE_TIMEOUT_MS = 60_000;
const IDLE_MS = 5 * 60_000;
/** The voice has 48 kHz, and s, sch and ch live up there. */
const BIT_RATE = 64_000;
/** AVSpeechUtterance rates, as on the desktop: 0 to 1, where 0.5 is natural speed. */
const SLOW_RATE = 0.1;
const NATURAL_RATE = 0.5;

const LIST_SCRIPT = `
ObjC.import("AVFoundation");
function run() {
  const voices = $.AVSpeechSynthesisVoice.speechVoices;
  const natural = [];
  for (let i = 0; i < voices.count; i++) {
    const voice = voices.objectAtIndex(i);
    const id = ObjC.unwrap(voice.identifier);
    if (id.includes(".siri.natural.")) natural.push({ id, language: ObjC.unwrap(voice.language) });
  }
  return JSON.stringify(natural);
}
`;

// Reads one JSON command per line and prints one JSON answer per line, one text after the other.
// - Never use speakUtterance or a second synthesizer: packages/desktop/src/ypaseo-speech.ts says why.
// - Two texts at once lose parts of both, and nothing cancels a text that has begun.
// - What is thrown in the callback would crash osascript.
// - Without `close`, which an old macOS lacks, the end of the file is missing.
const WRITER_SCRIPT = `
ObjC.import("AVFoundation");
ObjC.import("Foundation");
const input = $.NSFileHandle.fileHandleWithStandardInput;
const output = $.NSFileHandle.fileHandleWithStandardOutput;
let written = false;
ObjC.registerSubclass({
  name: "PaseoSpeechWriter",
  protocols: ["AVSpeechSynthesizerDelegate"],
  methods: { "speechSynthesizer:didFinishSpeechUtterance:": () => { written = true; } },
});
const synth = $.AVSpeechSynthesizer.alloc.init;
const events = $.PaseoSpeechWriter.alloc.init;
synth.delegate = events;

function create(path, format) {
  const settings = $({
    AVFormatIDKey: 1633772320, // aac
    AVSampleRateKey: Number(format.sampleRate),
    AVNumberOfChannelsKey: 1,
    AVEncoderBitRateKey: ${BIT_RATE},
  });
  const error = $();
  const file = $.AVAudioFile.alloc.initForWritingSettingsCommonFormatInterleavedError(
    $.NSURL.fileURLWithPath(path), settings, format.commonFormat, format.interleaved, error);
  if (file.isNil()) throw new Error(ObjC.unwrap(error.localizedDescription));
  if (!file.respondsToSelector("close")) throw new Error("This macOS cannot close a sound file.");
  return file;
}
function write({ text, voice, rate, path }) {
  const utterance = $.AVSpeechUtterance.speechUtteranceWithString(text);
  utterance.voice = $.AVSpeechSynthesisVoice.voiceWithIdentifier(voice);
  if (utterance.voice.isNil()) throw new Error("The voice is gone.");
  utterance.rate = rate;
  let file = null;
  let problem = null;
  let quietSince = Date.now();
  written = false;
  synth.writeUtteranceToBufferCallback(utterance, (buffer) => {
    quietSince = Date.now();
    try {
      if (problem || !Number(buffer.frameLength)) return;
      if (!file) file = create(path, buffer.format);
      const error = $();
      if (!file.writeFromBufferError(buffer, error)) throw new Error(ObjC.unwrap(error.localizedDescription));
    } catch (error) {
      problem = String(error);
    }
  });
  while (!written) {
    if (Date.now() - quietSince > 20000) throw new Error("The voice does not answer.");
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.01));
  }
  if (problem) throw new Error(problem);
  if (file) file.close;
  return file !== null;
}
function run() {
  let rest = $.NSMutableData.alloc.init;
  for (;;) {
    const chunk = input.availableData;
    if (!Number(chunk.length)) return;
    rest.appendData(chunk);
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(rest, $.NSUTF8StringEncoding));
    if (text === undefined || !text.includes("\\n")) continue;
    const lines = text.split("\\n");
    rest = $(lines.pop()).dataUsingEncoding($.NSUTF8StringEncoding).mutableCopy;
    for (const line of lines) {
      const answer = JSON.stringify({ sound: write(JSON.parse(line)) }) + "\\n";
      output.writeData($(answer).dataUsingEncoding($.NSUTF8StringEncoding));
    }
  }
}
`;

export interface SiriVoice {
  id: string;
  /** Such as `de-DE`. */
  language: string;
}

export interface SiriText {
  text: string;
  /** The `id` of a voice. */
  voice: string;
  slow: boolean;
  /** Where the .m4a file goes. */
  path: string;
}

/** The voices of this Mac that `say` cannot use, and a writer for them. */
export interface SiriVoices {
  list(): Promise<SiriVoice[]>;
  /** False when the text has no sound, and then there is no file. */
  write(text: SiriText): Promise<boolean>;
}

const listNaturalVoices = () =>
  new Promise<SiriVoice[]>((resolve, reject) => {
    const args = ["-l", "JavaScript", "-e", LIST_SCRIPT];
    execFile(OSASCRIPT, args, { timeout: LIST_TIMEOUT_MS }, (error, stdout) => {
      if (error) reject(error);
      else resolve(JSON.parse(stdout) as SiriVoice[]);
    });
  });

const startWriter = (): ChildProcess =>
  spawn(OSASCRIPT, ["-l", "JavaScript", "-e", WRITER_SCRIPT], { stdio: ["pipe", "pipe", "pipe"] });

/** One process stays warm between texts, because loading the voice takes most of a second. */
export function createSiriVoices({
  list = listNaturalVoices,
  start = startWriter,
  idleMs = IDLE_MS,
  timeoutMs = WRITE_TIMEOUT_MS,
}: {
  list?: () => Promise<SiriVoice[]>;
  start?: () => ChildProcess;
  idleMs?: number;
  timeoutMs?: number;
} = {}): SiriVoices {
  let writer: ChildProcess | null = null;
  let answered: ((sound: boolean) => void) | null = null;
  let failed: ((error: Error) => void) | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let last: Promise<unknown> = Promise.resolve();

  function startProcess(): ChildProcess {
    const child = start();
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
    child.stdin?.on("error", () => {});
    createInterface({ input: child.stdout! }).on("line", (line) => {
      if (writer === child) answered?.((JSON.parse(line) as { sound: boolean }).sound);
    });
    const ended = (error: Error) => {
      if (writer !== child) return;
      writer = null;
      failed?.(error);
    };
    child.on("error", ended);
    child.on("close", () =>
      ended(new Error(stderr.trim().split("\n")[0] || "The Siri voice ended.")),
    );
    return child;
  }

  async function writeNow({ text, voice, slow, path }: SiriText): Promise<boolean> {
    clearTimeout(idle);
    const child = (writer ??= startProcess());
    const rate = slow ? SLOW_RATE : NATURAL_RATE;
    let late: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<boolean>((resolve, reject) => {
        answered = resolve;
        failed = reject;
        late = setTimeout(() => {
          writer = null;
          child.kill("SIGKILL");
          reject(new Error("The Siri voice took too long."));
        }, timeoutMs);
        child.stdin?.write(`${JSON.stringify({ text, voice, rate, path })}\n`);
      });
    } finally {
      clearTimeout(late);
      answered = null;
      failed = null;
      // Its input closing is what ends the process, also when this server dies.
      idle = setTimeout(() => {
        writer?.stdin?.end();
        writer = null;
      }, idleMs);
      idle.unref();
    }
  }

  return {
    list,
    write(text) {
      const result = last.then(() => writeNow(text));
      last = result.catch(() => {});
      return result;
    },
  };
}
