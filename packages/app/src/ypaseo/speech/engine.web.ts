// YPaseo fork: see YPASEO.md. Where the voice comes from, best first. The desktop app on a Mac has
// macOS's own voices (packages/desktop/src/ypaseo-speech.ts). Elsewhere a host that is a Mac makes
// the sound (host-sounds.ts), and without one the browser's own speech is left.
import { getDesktopHost } from "@/desktop/host";
import { invokeDesktopCommand } from "@/desktop/electron/invoke";
import { hostSounds, type Sound } from "./host-sounds";
import { loadSaid } from "./said-store";
import type { SpeechEngine, SpeechOutcome, SpeechRequest } from "./types";
import { pickVoice } from "./voices";

const RATES = { slow: 0.6, natural: 1 } as const;
const VOICES_TIMEOUT_MS = 1000;

const onMacDesktop = () => getDesktopHost()?.platform?.toLowerCase() === "darwin";

let generation = 0;
// Chromium drops the events of an utterance nothing refers to.
let speaking: SpeechSynthesisUtterance | null = null;
let playing: AudioBufferSourceNode | null = null;
let output: AudioContext | null = null;

/** Takes 150 ms, so it is done before the first press. Asleep, it does not hold the audio device. */
function createOutput(): AudioContext {
  const context = new AudioContext();
  void context.suspend();
  return context;
}

/** Called in the press itself: a browser lets a page make sound only from there. */
function openOutput(): AudioContext {
  output ??= createOutput();
  void output.resume();
  return output;
}

function silence() {
  playing?.stop();
  playing = null;
  window.speechSynthesis?.cancel();
}

/** Chromium loads its voices after the first question about them. */
async function loadVoices(synthesis: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const voices = synthesis.getVoices();
  if (voices.length > 0) return voices;
  const waited = new AbortController();
  await Promise.race([
    new Promise((resolve) =>
      synthesis.addEventListener("voiceschanged", resolve, { signal: waited.signal }),
    ),
    new Promise((resolve) => setTimeout(resolve, VOICES_TIMEOUT_MS)),
  ]);
  waited.abort();
  return synthesis.getVoices();
}

/** Each way to speak answers "no-voice" to pass the text on to the next. */
type Speak = (request: SpeechRequest, stopped: () => boolean) => Promise<SpeechOutcome>;

const speakOnMac: Speak = ({ text, language, speed }) =>
  invokeDesktopCommand<SpeechOutcome>("ypaseo_speak", { text, language, speed });

async function play(sound: Sound, stopped: () => boolean): Promise<SpeechOutcome> {
  const context = openOutput();
  // Decoding takes the buffer away, and the store may still be writing it.
  const buffer = await context.decodeAudioData(sound.bytes.slice().buffer);
  if (stopped()) return "stopped";
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  playing = source;
  await new Promise((resolve) => {
    source.addEventListener("ended", resolve);
    source.start();
  });
  if (stopped()) return "stopped";
  playing = null;
  // Lets go of the audio device.
  void context.suspend();
  return "done";
}

/** The desktop app speaks what is not on this device yet by itself, which is as fast as asking. */
const speakFromDevice: Speak = async (request, stopped) => {
  const sound = await hostSounds.find(request);
  if (stopped()) return "stopped";
  return sound ? play(sound, stopped) : "no-voice";
};

const speakFromHost: Speak = async (request, stopped) => {
  const sound = await hostSounds.get(request);
  if (stopped()) return "stopped";
  return sound ? play(sound, stopped) : "no-voice";
};

const playSaid: Speak = async ({ recording }, stopped) => {
  const bytes = await loadSaid(recording!);
  if (stopped()) return "stopped";
  return bytes ? play({ bytes, mimeType: "audio/wav" }, stopped) : "no-voice";
};

const playGiven: Speak = async ({ load }, stopped) => {
  const sound = await load!();
  return stopped() ? "stopped" : play(sound, stopped);
};

const speakInBrowser: Speak = async ({ text, language, speed }, stopped) => {
  const synthesis = window.speechSynthesis;
  if (!synthesis) return "no-voice";
  const voice = pickVoice(await loadVoices(synthesis), language);
  if (stopped()) return "stopped";
  if (!voice) return "no-voice";
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = RATES[speed];
    utterance.addEventListener("end", () => resolve(stopped() ? "stopped" : "done"));
    utterance.addEventListener("error", ({ error }) => {
      if (error === "canceled" || error === "interrupted") resolve("stopped");
      else reject(new Error(error));
    });
    speaking = utterance;
    synthesis.speak(speaking);
  });
};

function waysToSpeak(request: SpeechRequest, onMac: boolean): Speak[] {
  if (request.load) return [playGiven];
  if (request.recording) return [playSaid];
  if (!onMac) return [speakFromHost, speakInBrowser];
  // Known at once, so the helper never waits for a look into the store.
  return [...(hostSounds.has(request) ? [speakFromDevice] : []), speakOnMac, speakFromHost];
}

export const speechEngine: SpeechEngine = {
  async speak(request) {
    const mine = ++generation;
    const stopped = () => mine !== generation;
    const onMac = onMacDesktop();
    silence();
    if (!onMac || request.recording || request.load) openOutput();
    let failure: unknown;
    for (const speak of waysToSpeak(request, onMac)) {
      try {
        const outcome = await speak(request, stopped);
        if (stopped()) return "stopped";
        if (outcome !== "no-voice") return outcome;
      } catch (error) {
        if (stopped()) return "stopped";
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return "no-voice";
  },
  stop() {
    generation += 1;
    silence();
    if (onMacDesktop()) void invokeDesktopCommand("ypaseo_stop_speaking").catch(() => {});
  },
  prepare(language) {
    if ("AudioContext" in window) output ??= createOutput();
    void hostSounds.load();
    if (onMacDesktop())
      void invokeDesktopCommand("ypaseo_prepare_speech", { language }).catch(() => {});
    // Asking for the voices is what makes the browser load them.
    else window.speechSynthesis?.getVoices();
  },
};
