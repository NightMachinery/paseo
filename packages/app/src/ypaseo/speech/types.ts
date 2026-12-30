// YPaseo fork: see YPASEO.md.
import type { Sound } from "./host-sounds";

export type SpeechSpeed = "slow" | "natural";

export interface SpeechRequest {
  text: string;
  /** BCP-47 tag. */
  language: string;
  speed: SpeechSpeed;
  /** The chat's host, which is the first asked for sound when this device needs a host's voice. */
  serverId?: string;
  /** The chat. Its next cards get their sounds before anybody presses them. */
  agentId?: string;
  /** Play this recording of the reader (said-store.ts) instead of speaking. */
  recording?: string;
  /** Play this sound instead: a voice message. Asked for in the press itself. */
  load?: () => Promise<Sound>;
}

/** How speaking ended. Any other failure rejects. */
export type SpeechOutcome = "done" | "stopped" | "no-voice";

export interface SpeechEngine {
  /** Settles when the text was spoken or stopped. Speaking stops what was being spoken. */
  speak(request: SpeechRequest): Promise<SpeechOutcome>;
  stop(): void;
  /** Loads what speaking this language needs. Silent, cheap to repeat, and never fails. */
  prepare(language: string): void;
}
