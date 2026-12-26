// YPaseo fork: see YPASEO.md. The one thing being spoken. It lives outside the components, so a
// message that scrolls away or finishes streaming neither stops the voice nor loses its stop button.
import { speechEngine } from "./engine";
import type { SpeechEngine, SpeechOutcome, SpeechRequest, SpeechSpeed } from "./types";

export function createSpeechPlayer(engine: SpeechEngine) {
  let active: SpeechRequest | null = null;
  let last: SpeechRequest | null = null;
  const listeners = new Set<() => void>();

  function setActive(next: SpeechRequest | null) {
    active = next;
    listeners.forEach((listener) => listener());
  }

  async function speak(request: SpeechRequest): Promise<SpeechOutcome> {
    last = request;
    setActive(request);
    try {
      return await engine.speak(request);
    } finally {
      if (active === request) setActive(null);
    }
  }

  /** False when nothing was being spoken. */
  function stop(): boolean {
    if (!active) return false;
    setActive(null);
    engine.stop();
    return true;
  }

  return {
    stop,
    canRepeat: () => last !== null,
    /** Speaks the last request again from its start; null when there was none. */
    repeat: () => (last ? speak({ ...last }) : null),
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The speed this text is being spoken at now, or null. */
    speedOf(text: string, language: string): SpeechSpeed | null {
      return active?.text === text && active.language === language ? active.speed : null;
    },
    /** Speaks, or stops when exactly this is being spoken. */
    async toggle(request: SpeechRequest): Promise<SpeechOutcome> {
      if (this.speedOf(request.text, request.language) === request.speed) {
        stop();
        return "stopped";
      }
      return speak(request);
    },
  };
}

export const speechPlayer = createSpeechPlayer(speechEngine);
