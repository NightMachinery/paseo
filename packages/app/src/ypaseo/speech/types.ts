// YPaseo fork: see YPASEO.md.
export type SpeechSpeed = "slow" | "natural";

export interface SpeechRequest {
  text: string;
  /** BCP-47 tag. */
  language: string;
  speed: SpeechSpeed;
  /** The chat's host, which is the first asked for sound when this device needs a host's voice. */
  serverId?: string;
  /** Play this recording of the reader (said-store.ts) instead of speaking. */
  recording?: string;
}

/** How speaking ended. Any other failure rejects. */
export type SpeechOutcome = "done" | "stopped" | "no-voice";

export interface SpeechEngine {
  /** Settles when the text was spoken or stopped. Speaking stops what was being spoken. */
  speak(request: SpeechRequest): Promise<SpeechOutcome>;
  stop(): void;
  /** Loads what speaking this language needs. Silent, cheap to repeat, and never fails. */
  prepare(language: string): void;
  /** Fetches the sound, where that takes a host, so a later press is heard at once. Silent. Returns
   * a function that takes the wish back. */
  preload(request: SpeechRequest): () => void;
}
