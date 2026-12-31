import type { DictationEmptyReason } from "@/dictation/empty-transcript-reason";
import type { AudioCaptureStartFailure } from "@/audio";
import { i18n } from "@/i18n/i18next";

export type DictationStatus =
  | "idle"
  | "recording"
  | "paused"
  | "uploading"
  | "failed"
  // Finished, but produced no text. `emptyReason` says why; the audio is kept for retry.
  | "empty";

export interface UseDictationOptions {
  client: import("@getpaseo/client/internal/daemon-client").DaemonClient | null;
  /** YPaseo fork: see YPASEO.md (voice messages). `segments` is the recording itself. */
  onTranscript: (text: string, meta: { requestId: string; segments?: string[] }) => void;
  /**
   * YPaseo fork: see YPASEO.md (voice messages). The recording is wanted, words or not: one that
   * is not silent goes to `onTranscript` with an empty text.
   */
  takesRecording?: boolean;
  /**
   * YPaseo fork: see YPASEO.md (voice messages). A recording that is not silent goes to
   * `onRecording` the moment it ends, and nothing to `onTranscript`.
   */
  beforeWords?: boolean;
  /** `words` is empty in the end when nothing was understood. */
  onRecording?: (recording: { segments: string[]; words: Promise<string> }) => void;
  onPartialTranscript?: (text: string, meta: { requestId: string }) => void;
  onError?: (error: Error) => void;
  onPermanentFailure?: (error: Error, context: { requestId: string }) => void;
  /** YPaseo fork: see YPASEO.md. The failed recording is on this device, and its place is taken. */
  onFailedRecording?: (recording: { id: string; durationMs: number; segments: string[] }) => void;
  canStart?: () => boolean;
  canConfirm?: () => boolean;
  enableDuration?: boolean;
}

export interface UseDictationResult {
  isRecording: boolean;
  isRecordingActive: () => boolean;
  isProcessing: boolean;
  partialTranscript: string;
  volume: number;
  duration: number;
  error: string | null;
  startError: AudioCaptureStartFailure | null;
  clearStartError: () => void;
  status: DictationStatus;
  emptyReason: DictationEmptyReason | null;
  // True while recording and no audible audio has arrived in the last SILENCE_HOLD_MS.
  isHearingSilence: boolean;
  startDictation: () => Promise<void>;
  cancelDictation: () => Promise<void>;
  confirmDictation: () => Promise<void>;
  retryFailedDictation: () => Promise<void>;
  discardFailedDictation: () => void;
  reset: () => void;
}

export const DURATION_TICK_MS = 1000;
export const PCM_DICTATION_FORMAT = "audio/pcm;rate=16000;bits=16";

export const toError = (error: unknown): Error => {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return new Error(error);
  }
  return new Error(i18n.t("common.errors.unexpectedDictationError"));
};
