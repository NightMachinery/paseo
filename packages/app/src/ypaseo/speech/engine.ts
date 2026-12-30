// YPaseo fork: see YPASEO.md. The phone plays sounds a host made. engine.web.ts is the web and
// desktop one.
import { hostSounds } from "./host-sounds";
import { playSound, preparePlayer } from "./lasting-player";
import { loadSaid } from "./said-store";
import type { SpeechEngine, SpeechRequest } from "./types";

let current: AbortController | null = null;

async function soundOf(request: SpeechRequest) {
  if (request.load) return request.load();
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
      await playSound(sound, mine.signal);
      return "done";
    } catch (error) {
      if (mine.signal.aborted) return "stopped";
      throw error;
    }
  },
  stop: () => current?.abort(),
  prepare: preparePlayer,
};
