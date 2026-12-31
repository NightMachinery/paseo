import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AudioCaptureStartError, type AudioCaptureStartFailure } from "@/audio";
import { DictationStreamSender } from "@/dictation/dictation-stream-sender";
import {
  resolveDictationEmptyReason,
  type DictationEmptyReason,
} from "@/dictation/empty-transcript-reason";
import { pcm16PeakFromBase64 } from "@/dictation/pcm-level";
import { getDictationRecordingStore, type DictationRecordingOutcome } from "@/dictation/recordings";
import { DictationRecordingKeeper } from "@/dictation/recordings/keeper";
import { pcmDurationMs } from "@/dictation/recordings/store";
import { SilenceMonitor, systemSilenceClock } from "@/dictation/silence-monitor";
import { useDictationAudioSource } from "@/hooks/use-dictation-audio-source";
import { i18n } from "@/i18n/i18next";
import { generateMessageId } from "@/types/stream";
import { AttemptGuard } from "@/utils/attempt-guard";
import {
  DURATION_TICK_MS,
  PCM_DICTATION_FORMAT,
  toError,
  type DictationStatus,
  type UseDictationOptions,
  type UseDictationResult,
} from "./use-dictation.shared";

const createSender = (client: UseDictationOptions["client"]) =>
  new DictationStreamSender({
    client,
    format: PCM_DICTATION_FORMAT,
    createDictationId: generateMessageId,
  });

const createKeeper = (onErrorRef: { readonly current: UseDictationOptions["onError"] }) =>
  new DictationRecordingKeeper({
    store: getDictationRecordingStore(),
    createId: generateMessageId,
    now: Date.now,
    onSaveFailed: (saveError) => {
      const normalized = toError(saveError);
      console.error("[useDictation] Failed to save dictation recording", normalized);
      onErrorRef.current?.(
        new Error(i18n.t("message.dictation.saveFailed", { error: normalized.message })),
      );
    },
  });

// YPaseo fork: see YPASEO.md (voice messages). Never fails: the recording is with the model, and
// Recent dictations says what went wrong and can try again.
async function transcribeDetached(
  sender: DictationStreamSender,
  keeper: DictationRecordingKeeper,
  partial: string,
): Promise<string> {
  let text = "";
  let outcome: DictationRecordingOutcome;
  try {
    text = ((await sender.finish(sender.getFinalSeq())).text.trim() || partial).trim();
    outcome = text ? { kind: "transcribed", text } : { kind: "empty", reason: "no-speech" };
  } catch (error) {
    console.error("[useDictation] Failed to transcribe a recording that was sent", error);
    outcome = { kind: "failed", error: toError(error).message };
  }
  sender.dispose();
  await keeper.recordOutcome(outcome).catch((error: unknown) => {
    console.error("[useDictation] Failed to update dictation recording", error);
  });
  return text;
}

export function useDictation(options: UseDictationOptions): UseDictationResult {
  const { t } = useTranslation();
  const {
    client,
    onTranscript,
    onPartialTranscript,
    onError,
    onPermanentFailure,
    onFailedRecording,
    takesRecording = false,
    beforeWords,
    onRecording,
    canStart,
    canConfirm,
    enableDuration = false,
  } = options;

  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [partialTranscript, setPartialTranscript] = useState("");
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [startError, setStartError] = useState<AudioCaptureStartFailure | null>(null);
  const clearStartError = useCallback(() => setStartError(null), []);
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [emptyReason, setEmptyReason] = useState<DictationEmptyReason | null>(null);
  const latestPartialTranscriptRef = useRef("");
  // Loudest sample captured in the current recording; explains an empty transcript.
  const recordingPeakRef = useRef(0);
  const [isHearingSilence, setIsHearingSilence] = useState(true);
  const silenceMonitorRef = useRef<SilenceMonitor | null>(null);
  if (!silenceMonitorRef.current) {
    silenceMonitorRef.current = new SilenceMonitor({
      clock: systemSilenceClock,
      onChange: setIsHearingSilence,
    });
  }
  const resetHeardSound = useCallback(() => {
    silenceMonitorRef.current?.reset();
  }, []);

  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const onPartialTranscriptRef = useRef(onPartialTranscript);
  useEffect(() => {
    onPartialTranscriptRef.current = onPartialTranscript;
  }, [onPartialTranscript]);

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const onPermanentFailureRef = useRef(onPermanentFailure);
  useEffect(() => {
    onPermanentFailureRef.current = onPermanentFailure;
  }, [onPermanentFailure]);

  const onFailedRecordingRef = useRef(onFailedRecording);
  useEffect(() => {
    onFailedRecordingRef.current = onFailedRecording;
  }, [onFailedRecording]);

  const takesRecordingRef = useRef(takesRecording);
  useEffect(() => {
    takesRecordingRef.current = takesRecording;
  }, [takesRecording]);

  const onRecordingRef = useRef(beforeWords ? onRecording : undefined);
  useEffect(() => {
    onRecordingRef.current = beforeWords ? onRecording : undefined;
  }, [beforeWords, onRecording]);

  const isRecordingRef = useRef(isRecording);
  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);
  const isRecordingActive = useCallback(() => isRecordingRef.current, []);

  const isProcessingRef = useRef(isProcessing);
  useEffect(() => {
    isProcessingRef.current = isProcessing;
  }, [isProcessing]);

  // duration is used for UI only; no need to mirror into a ref.

  const durationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptGuardRef = useRef(new AttemptGuard());
  const actionGateRef = useRef<{ starting: boolean; confirming: boolean; cancelling: boolean }>({
    starting: false,
    confirming: false,
    cancelling: false,
  });

  // YPaseo fork: see YPASEO.md. Canceled before the microphone was open.
  const startCanceledRef = useRef(false);

  const senderRef = useRef<DictationStreamSender | null>(null);
  senderRef.current ??= createSender(client);
  useEffect(() => {
    senderRef.current?.setClient(client);
  }, [client]);

  // The device copy of the current recording, so outcomes and retries update one entry.
  const keeperRef = useRef<DictationRecordingKeeper | null>(null);
  keeperRef.current ??= createKeeper(onErrorRef);

  const stopDurationTracking = useCallback(() => {
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }
  }, []);

  const startDurationTracking = useCallback(() => {
    if (!enableDuration) {
      return;
    }
    if (durationIntervalRef.current) {
      return;
    }
    durationIntervalRef.current = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, DURATION_TICK_MS);
  }, [enableDuration]);

  useEffect(() => {
    if (!enableDuration) {
      stopDurationTracking();
      setDuration(0);
    }
  }, [enableDuration, stopDurationTracking]);

  const reportError = useCallback(
    (err: unknown, context?: string) => {
      const normalized = toError(err);
      if (normalized.name === "AttemptCancelledError") {
        return;
      }
      if (context) {
        console.error(`[useDictation] ${context}`, normalized);
      } else {
        console.error("[useDictation]", normalized);
      }
      setError(normalized.message);
      onErrorRef.current?.(normalized);
    },
    [setError],
  );

  // Saved once per recording, when its transcription is first attempted, so the audio
  // survives a failure, an empty result or the app quitting mid-transcription.
  // A failed save is reported and retried by the next call, such as a Retry.
  const saveRecording = useCallback(() => {
    keeperRef.current?.keep(senderRef.current?.getSegments() ?? []);
  }, []);

  const recordOutcome = useCallback((outcome: DictationRecordingOutcome) => {
    keeperRef.current?.recordOutcome(outcome).catch((outcomeError: unknown) => {
      console.error("[useDictation] Failed to update dictation recording", outcomeError);
    });
  }, []);

  const clearStreamingState = useCallback(() => {
    senderRef.current?.clearAll();
    keeperRef.current?.forget();
    recordingPeakRef.current = 0;
    latestPartialTranscriptRef.current = "";
    setPartialTranscript("");
    setEmptyReason(null);
  }, []);

  // YPaseo fork: see YPASEO.md. The composer keeps a failed recording as a mark in its text. One
  // that could not be saved stays here, where it can still be retried.
  const handOverFailedRecording = useCallback(async () => {
    const segments = senderRef.current?.getSegments() ?? [];
    const durationMs = pcmDurationMs(segments);
    const id = await keeperRef.current?.savedId();
    if (!id || !onFailedRecordingRef.current) return;
    if (isRecordingRef.current || isProcessingRef.current) return;
    setStatus("idle");
    setDuration(0);
    setError(null);
    clearStreamingState();
    onFailedRecordingRef.current({ id, durationMs, segments });
  }, [clearStreamingState]);

  const startNewStream = useCallback(async (reason: string) => {
    await senderRef.current?.restartStream(reason);
  }, []);

  const ensureFinalTranscript = useCallback(async (finalSeq: number): Promise<string> => {
    const result = await senderRef.current!.finish(finalSeq);
    return result.text;
  }, []);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.subscribeConnectionStatus((next) => {
      if (next.status !== "connected") {
        return;
      }
      if (!isRecordingRef.current) {
        return;
      }
      void startNewStream("reconnect").catch((err) => {
        reportError(err, "Failed to restart dictation stream after reconnect");
      });
    });
  }, [client, reportError, startNewStream]);

  useEffect(() => {
    if (!client) {
      return;
    }
    return client.on("dictation_stream_partial", (message) => {
      if (message.type !== "dictation_stream_partial") {
        return;
      }
      const activeDictationId = senderRef.current?.getDictationId();
      if (!activeDictationId) {
        return;
      }
      if (message.payload.dictationId !== activeDictationId) {
        return;
      }
      const next = message.payload.text ?? "";
      latestPartialTranscriptRef.current = next;
      setPartialTranscript(next);
      onPartialTranscriptRef.current?.(next, { requestId: generateMessageId() });
    });
  }, [client]);

  const handleStreamingTranscriptionSuccess = useCallback(
    (text: string, requestId: string) => {
      setIsProcessing(false);
      isProcessingRef.current = false;
      setDuration(0);
      setStatus("idle");

      const transcriptText =
        text.trim().length > 0 ? text.trim() : latestPartialTranscriptRef.current.trim();

      if (!transcriptText) {
        // Keep the audio so the user can retry, and say why nothing came back.
        const reason = resolveDictationEmptyReason({
          segmentCount: senderRef.current?.getSegmentCount() ?? 0,
          peak: recordingPeakRef.current,
        });
        recordOutcome({ kind: "empty", reason });
        // YPaseo fork: see YPASEO.md (voice messages). A model that hears judges for itself.
        if (reason !== "no-speech" || !takesRecordingRef.current) {
          setStatus("empty");
          setEmptyReason(reason);
          return;
        }
      } else {
        recordOutcome({ kind: "transcribed", text: transcriptText });
      }
      const segments = senderRef.current?.getSegments() ?? []; // YPaseo fork: see YPASEO.md
      clearStreamingState();
      onTranscriptRef.current?.(transcriptText, { requestId, segments });
    },
    [clearStreamingState, recordOutcome],
  );

  // YPaseo fork: see YPASEO.md (voice messages). The recording goes on its way, and the next one can
  // start, while this one is transcribed.
  const handOverRecording = useCallback((): boolean => {
    const sender = senderRef.current;
    const keeper = keeperRef.current;
    const segments = sender?.getSegments() ?? [];
    const reason = resolveDictationEmptyReason({
      segmentCount: segments.length,
      peak: recordingPeakRef.current,
    });
    if (!onRecordingRef.current || !sender || !keeper || reason !== "no-speech") return false;
    const words = transcribeDetached(sender, keeper, latestPartialTranscriptRef.current);
    senderRef.current = createSender(client);
    keeperRef.current = createKeeper(onErrorRef);
    setIsProcessing(false);
    isProcessingRef.current = false;
    setDuration(0);
    setStatus("idle");
    clearStreamingState();
    onRecordingRef.current({ segments, words });
    return true;
  }, [clearStreamingState, client]);

  const handleDictationFailure = useCallback(
    (failure: unknown) => {
      const normalized = toError(failure);
      const failureId = generateMessageId();
      stopDurationTracking();
      setIsProcessing(false);
      isProcessingRef.current = false;
      isRecordingRef.current = false;
      setIsRecording(false);

      if (senderRef.current?.hasSegments()) {
        setStatus("failed");
        saveRecording();
        recordOutcome({ kind: "failed", error: normalized.message });
        onPermanentFailureRef.current?.(normalized, { requestId: failureId });
        void handOverFailedRecording();
      } else {
        setStatus("idle");
      }

      reportError(normalized, "Failed to complete dictation");
    },
    [handOverFailedRecording, recordOutcome, reportError, saveRecording, stopDurationTracking],
  );

  const observePeak = (peak: number) => {
    recordingPeakRef.current = Math.max(recordingPeakRef.current, peak);
    silenceMonitorRef.current?.observePeak(peak);
  };
  const audio = useDictationAudioSource({
    onPcmSegment: (audioData) => {
      observePeak(pcm16PeakFromBase64(audioData));
      senderRef.current?.enqueueSegment(audioData);
    },
    onPeak: observePeak,
    onError: (err) => {
      onErrorRef.current?.(err);
    },
    onInterruption: () => {
      try {
        senderRef.current?.cancel();
      } catch {
        // no-op
      }
      handleDictationFailure(new Error("Dictation was interrupted by another audio source."));
    },
  });
  const audioStopRef = useRef(audio.stop);
  useEffect(() => {
    audioStopRef.current = audio.stop;
  }, [audio.stop]);

  const startDictation = useCallback(async () => {
    if (
      actionGateRef.current.starting ||
      actionGateRef.current.confirming ||
      actionGateRef.current.cancelling
    ) {
      return;
    }
    if (isRecordingRef.current || isProcessingRef.current) {
      return;
    }
    const startAllowed = canStart ? canStart() : true;
    if (!startAllowed) {
      return;
    }

    actionGateRef.current.starting = true;
    startCanceledRef.current = false;
    setError(null);
    setStartError(null);
    setPartialTranscript("");
    setDuration(0);
    setIsProcessing(false);
    setStatus("recording");
    clearStreamingState();
    resetHeardSound();

    let captureStarted = false;
    try {
      await audio.start();
      captureStarted = true;
      if (startCanceledRef.current) {
        await audio.stop();
        clearStreamingState();
        return;
      }
      isRecordingRef.current = true;
      setIsRecording(true);
      if (enableDuration) {
        startDurationTracking();
      }
      if (client?.isConnected) {
        await startNewStream("start");
      }
    } catch (err) {
      await audio.stop().catch(() => undefined);
      stopDurationTracking();
      isRecordingRef.current = false;
      setIsRecording(false);
      setStatus("idle");
      if (captureStarted) {
        reportError(err, "Failed to start dictation stream");
      } else {
        console.error("[useDictation] Failed to start dictation capture", err);
        setStartError(err instanceof AudioCaptureStartError ? err.reason : "startFailed");
      }
    } finally {
      actionGateRef.current.starting = false;
    }
  }, [
    audio,
    canStart,
    clearStreamingState,
    client,
    enableDuration,
    reportError,
    resetHeardSound,
    startDurationTracking,
    startNewStream,
    stopDurationTracking,
  ]);

  const cancelDictation = useCallback(async () => {
    attemptGuardRef.current.cancel();
    if (actionGateRef.current.cancelling) {
      return;
    }
    if (!isRecordingRef.current && !isProcessingRef.current) {
      if (actionGateRef.current.starting) {
        startCanceledRef.current = true;
        setStatus("idle");
      }
      return;
    }
    actionGateRef.current.cancelling = true;
    stopDurationTracking();
    setDuration(0);
    setError(null);

    try {
      try {
        senderRef.current?.cancel();
      } catch {
        // no-op
      }
      await audio.stop();
    } catch (err) {
      reportError(err, "Failed to cancel dictation");
    } finally {
      isRecordingRef.current = false;
      setIsRecording(false);
      setIsProcessing(false);
      isProcessingRef.current = false;
      setStatus("idle");
      clearStreamingState();
      actionGateRef.current.cancelling = false;
    }
  }, [audio, clearStreamingState, reportError, stopDurationTracking]);

  const confirmDictation = useCallback(async () => {
    if (actionGateRef.current.confirming) {
      return;
    }
    if (!isRecordingRef.current || isProcessingRef.current) {
      return;
    }
    const confirmAllowed = canConfirm ? canConfirm() : true;
    if (!confirmAllowed) {
      return;
    }

    actionGateRef.current.confirming = true;
    setError(null);
    stopDurationTracking();
    setIsProcessing(true);
    isProcessingRef.current = true;

    const attemptId = attemptGuardRef.current.next();

    try {
      await audio.stop();
      attemptGuardRef.current.assertCurrent(attemptId);

      setStatus("uploading");
      isRecordingRef.current = false;
      setIsRecording(false);

      const finalSeq = senderRef.current?.getFinalSeq() ?? -1;
      if (finalSeq < 0) {
        handleStreamingTranscriptionSuccess("", generateMessageId());
        return;
      }

      saveRecording();
      if (handOverRecording()) return; // YPaseo fork: see YPASEO.md (voice messages)
      const transcriptText = await ensureFinalTranscript(finalSeq);
      attemptGuardRef.current.assertCurrent(attemptId);
      handleStreamingTranscriptionSuccess(transcriptText, generateMessageId());
    } catch (err) {
      if (err instanceof Error && err.name === "AttemptCancelledError") {
        return;
      }
      handleDictationFailure(err);
    } finally {
      actionGateRef.current.confirming = false;
    }
  }, [
    audio,
    canConfirm,
    handOverRecording,
    handleDictationFailure,
    handleStreamingTranscriptionSuccess,
    saveRecording,
    stopDurationTracking,
    ensureFinalTranscript,
  ]);

  const retryFailedDictation = useCallback(async () => {
    if (!senderRef.current?.hasSegments()) {
      return;
    }
    setError(null);
    setEmptyReason(null);
    setStatus("uploading");
    setIsProcessing(true);
    isProcessingRef.current = true;

    try {
      if (!client?.isConnected) {
        throw new Error(t("common.errors.daemonClientDisconnected"));
      }
      saveRecording();
      senderRef.current.resetStreamForReplay();
      const finalSeq = senderRef.current.getFinalSeq();
      const text = await ensureFinalTranscript(finalSeq);
      handleStreamingTranscriptionSuccess(text, generateMessageId());
    } catch (err) {
      if (err instanceof Error && err.name === "AttemptCancelledError") {
        return;
      }
      handleDictationFailure(err);
    }
  }, [
    client,
    ensureFinalTranscript,
    handleDictationFailure,
    handleStreamingTranscriptionSuccess,
    saveRecording,
    t,
  ]);

  const discardFailedDictation = useCallback(() => {
    setIsProcessing(false);
    isProcessingRef.current = false;
    setDuration(0);
    setStatus("idle");
    setError(null);
    clearStreamingState();
  }, [clearStreamingState]);

  const reset = useCallback(() => {
    setIsRecording(false);
    isRecordingRef.current = false;
    setIsProcessing(false);
    isProcessingRef.current = false;
    stopDurationTracking();
    setDuration(0);
    setError(null);
    setStartError(null);
    setStatus("idle");
    clearStreamingState();
  }, [clearStreamingState, stopDurationTracking]);

  useEffect(() => {
    const attemptGuard = attemptGuardRef.current;
    const audioStop = audioStopRef;
    const silenceMonitor = silenceMonitorRef.current;
    return () => {
      attemptGuard.cancel();
      stopDurationTracking();
      silenceMonitor?.dispose();
      void audioStop.current().catch(() => undefined);
      senderRef.current?.dispose();
    };
  }, [stopDurationTracking]);

  const effectiveStatus = status === "recording" && audio.isPaused ? "paused" : status;

  return {
    isRecording,
    isRecordingActive,
    isProcessing,
    partialTranscript,
    volume: audio.volume,
    duration,
    error,
    startError,
    clearStartError,
    status: effectiveStatus,
    emptyReason,
    // From the start on: the recorder shows at once, and changes color when it hears something.
    isHearingSilence: effectiveStatus === "recording" && isHearingSilence,
    startDictation,
    cancelDictation,
    confirmDictation,
    retryFailedDictation,
    discardFailedDictation,
    reset,
  };
}

export type {
  DictationStatus,
  UseDictationOptions,
  UseDictationResult,
} from "./use-dictation.shared";
