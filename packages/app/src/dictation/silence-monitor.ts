import { isAudiblePeak, pcm16PeakFromBase64 } from "./pcm-level";

// Long enough to ride out the pauses between words without flickering.
export const SILENCE_HOLD_MS = 1500;

export interface SilenceClock {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemSilenceClock: SilenceClock = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Tracks whether the microphone has delivered audible audio recently. It reports
 * silence from `reset()` until an audible chunk arrives, and again once
 * `holdMs` passes without one. `onChange` fires only on transitions.
 */
export class SilenceMonitor {
  private readonly clock: SilenceClock;
  private readonly holdMs: number;
  private readonly onChange: (hearingSilence: boolean) => void;
  private hearingSilence = true;
  private pendingSilence: unknown = null;

  constructor(input: {
    clock: SilenceClock;
    onChange: (hearingSilence: boolean) => void;
    holdMs?: number;
  }) {
    this.clock = input.clock;
    this.onChange = input.onChange;
    this.holdMs = input.holdMs ?? SILENCE_HOLD_MS;
  }

  isHearingSilence(): boolean {
    return this.hearingSilence;
  }

  observePcmSegment(base64Pcm: string): void {
    this.observePeak(pcm16PeakFromBase64(base64Pcm));
  }

  /** For callers that already decoded the chunk's peak. */
  observePeak(peak: number): void {
    if (!isAudiblePeak(peak)) {
      return;
    }
    this.cancelPendingSilence();
    this.setHearingSilence(false);
    this.pendingSilence = this.clock.setTimeout(() => {
      this.pendingSilence = null;
      this.setHearingSilence(true);
    }, this.holdMs);
  }

  reset(): void {
    this.cancelPendingSilence();
    this.setHearingSilence(true);
  }

  dispose(): void {
    this.cancelPendingSilence();
  }

  private cancelPendingSilence(): void {
    if (this.pendingSilence !== null) {
      this.clock.clearTimeout(this.pendingSilence);
      this.pendingSilence = null;
    }
  }

  private setHearingSilence(next: boolean): void {
    if (this.hearingSilence === next) {
      return;
    }
    this.hearingSilence = next;
    this.onChange(next);
  }
}
