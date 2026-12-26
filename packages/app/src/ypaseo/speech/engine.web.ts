// YPaseo fork: see YPASEO.md. The desktop app on a Mac speaks through macOS, which has the better
// voices (packages/desktop/src/ypaseo-speech.ts); everything else uses the browser's own speech.
import { getDesktopHost } from "@/desktop/host";
import { invokeDesktopCommand } from "@/desktop/electron/invoke";
import type { SpeechEngine, SpeechOutcome, SpeechRequest } from "./types";
import { pickVoice } from "./voices";

const RATES = { slow: 0.6, natural: 1 } as const;
const VOICES_TIMEOUT_MS = 1000;

const onMacDesktop = () => getDesktopHost()?.platform?.toLowerCase() === "darwin";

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

let generation = 0;
// Chromium drops the events of an utterance nothing refers to.
let speaking: SpeechSynthesisUtterance | null = null;

async function speakInBrowser({ text, language, speed }: SpeechRequest): Promise<SpeechOutcome> {
  const synthesis = window.speechSynthesis;
  if (!synthesis) return "no-voice";
  const mine = ++generation;
  synthesis.cancel();
  const voice = pickVoice(await loadVoices(synthesis), language);
  if (mine !== generation) return "stopped";
  if (!voice) return "no-voice";
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = RATES[speed];
    utterance.addEventListener("end", () => resolve(mine === generation ? "done" : "stopped"));
    utterance.addEventListener("error", ({ error }) => {
      if (error === "canceled" || error === "interrupted") resolve("stopped");
      else reject(new Error(error));
    });
    speaking = utterance;
    synthesis.speak(speaking);
  });
}

export const speechEngine: SpeechEngine = {
  speak(request) {
    return onMacDesktop()
      ? invokeDesktopCommand<SpeechOutcome>("ypaseo_speak", { ...request })
      : speakInBrowser(request);
  },
  stop() {
    if (onMacDesktop()) {
      void invokeDesktopCommand("ypaseo_stop_speaking").catch(() => {});
      return;
    }
    generation += 1;
    window.speechSynthesis?.cancel();
  },
  prepare(language) {
    if (onMacDesktop())
      void invokeDesktopCommand("ypaseo_prepare_speech", { language }).catch(() => {});
    // Asking for the voices is what makes the browser load them.
    else window.speechSynthesis?.getVoices();
  },
};
