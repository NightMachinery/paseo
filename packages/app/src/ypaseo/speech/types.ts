// YPaseo fork: see YPASEO.md.
export type SpeechSpeed = "slow" | "natural";

export interface SpeechRequest {
  text: string;
  /** BCP-47 tag. */
  language: string;
  speed: SpeechSpeed;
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
