// YPaseo fork: see YPASEO.md (comments on images). Speaks a comment instead of typing it. The words
// go to the comment that was open when the recording began.
import { useCallback, useRef, useState } from "react";
import { useDictation } from "@/hooks/use-dictation";
import { useIsDictationReady } from "@/hooks/use-is-dictation-ready";
import {
  useHostRuntimeAgentDirectoryStatus,
  useHostRuntimeClient,
  useHostRuntimeIsConnected,
} from "@/runtime/host-runtime";
import { COMMENT_TEXT } from "./text";

export function useCommentDictation(
  serverId: string,
  onWords: (comment: string, words: string) => void,
) {
  const client = useHostRuntimeClient(serverId);
  const isAvailable = useIsDictationReady({
    serverId,
    isConnected: useHostRuntimeIsConnected(serverId),
    agentDirectoryStatus: useHostRuntimeAgentDirectoryStatus(serverId),
  });
  const comment = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const isConnected = useCallback(() => {
    if (client?.isConnected) return true;
    setProblem(COMMENT_TEXT.notConnected);
    return false;
  }, [client]);
  const {
    isRecording,
    isRecordingActive,
    isProcessing,
    duration,
    status,
    startDictation,
    cancelDictation,
    confirmDictation,
    retryFailedDictation,
    discardFailedDictation,
  } = useDictation({
    client,
    onTranscript: useCallback(
      (text: string) => {
        const words = text.trim();
        if (words && comment.current) onWords(comment.current, words);
      },
      [onWords],
    ),
    onError: useCallback((error: Error) => setProblem(error.message), []),
    canStart: isConnected,
    canConfirm: isConnected,
    enableDuration: true,
  });
  const start = useCallback(
    (into: string) => {
      comment.current = into;
      setProblem(null);
      discardFailedDictation();
      void startDictation();
    },
    [discardFailedDictation, startDictation],
  );
  const stop = useCallback(() => void confirmDictation(), [confirmDictation]);
  const cancel = useCallback(() => void cancelDictation(), [cancelDictation]);
  const retry = useCallback(() => {
    setProblem(null);
    void retryFailedDictation();
  }, [retryFailedDictation]);
  return {
    /** False while the host cannot write speech down. */
    isAvailable,
    isRecording,
    isRecordingActive,
    isProcessing,
    duration,
    problem: dictationProblem(status) ?? problem,
    canRetry: status === "failed",
    start,
    stop,
    cancel,
    retry,
  };
}

function dictationProblem(status: string): string | null {
  if (status === "failed") return COMMENT_TEXT.dictationFailed;
  return status === "empty" ? COMMENT_TEXT.nothingHeard : null;
}

export type CommentDictation = ReturnType<typeof useCommentDictation>;
