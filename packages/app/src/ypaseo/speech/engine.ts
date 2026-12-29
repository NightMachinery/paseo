// YPaseo fork: see YPASEO.md. The phone plays sounds a host made. engine.web.ts is the web and
// desktop one.
import { playEncodedAudio } from "@/audio/audio-engine.native";
import { hostSounds } from "./host-sounds";
import { loadSaid } from "./said-store";
import type { SpeechEngine, SpeechRequest } from "./types";

let current: AbortController | null = null;

async function soundOf(request: SpeechRequest) {
  if (!request.recording) return hostSounds.get(request);
  const bytes = await loadSaid(request.recording);
  return bytes && { bytes, mimeType: "audio/wav" };
}

export const speechEngine: SpeechEngine = {
  async speak(request) {
    current?.abort();
    const mine = new AbortController();
    current = mine;
    const sound = await soundOf(request);
    if (mine.signal.aborted) return "stopped";
    if (!sound) return "no-voice";
    try {
      await playEncodedAudio(sound.bytes, sound.mimeType, mine.signal, NO_CAPTURE);
      return "done";
    } catch (error) {
      if (mine.signal.aborted) return "stopped";
      throw error;
    }
  },
  stop: () => current?.abort(),
  prepare() {},
  preload: (request) => hostSounds.preload(request),
};

const NO_CAPTURE = { isCaptureActive: () => false };
