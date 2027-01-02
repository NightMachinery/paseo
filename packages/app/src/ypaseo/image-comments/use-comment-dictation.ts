// YPaseo fork: a recording belongs to the comment open when it started.
import { useEffect, useId, useMemo, useRef } from "react";
import { dictationStore } from "@/dictation";
import { useDictation } from "@/hooks/use-dictation";
import { useIsDictationReady } from "@/hooks/use-is-dictation-ready";
import { useStableEvent } from "@/hooks/use-stable-event";
import { COMMENT_TEXT } from "./text";

function problemText(status: string, couldNotStart: boolean): string | null {
  if (status === "failed") return COMMENT_TEXT.dictationFailed;
  if (status === "empty") return COMMENT_TEXT.nothingHeard;
  return couldNotStart ? COMMENT_TEXT.notConnected : null;
}

export function useCommentDictation(
  serverId: string,
  onWords: (comment: string, words: string) => void,
) {
  const id = useId();
  const target = useMemo(() => ({ key: "image-comment:" + id, sendsTo: id, open: null }), [id]);
  const isAvailable = useIsDictationReady({ serverId });
  const comment = useRef<string | null>(null);
  const dictation = useDictation({ target, serverId, muteAudioWhileDictating: false });
  const receiveTranscript = useStableEvent((text: string) => {
    const words = text.trim();
    if (words && comment.current) onWords(comment.current, words);
  });
  const cancel = useStableEvent(() => void dictation.cancelDictation());
  useEffect(() => {
    const detach = dictationStore.attachComposer(target, { isOnScreen: true, receiveTranscript });
    return () => {
      cancel();
      detach();
    };
  }, [cancel, receiveTranscript, target]);
  const start = useStableEvent((into: string) => {
    comment.current = into;
    void dictation.startDictation();
  });
  const stop = useStableEvent(() => void dictation.confirmDictation());
  const status = dictation.status.kind;
  const isRecording = status === "recording" || status === "paused";
  return {
    isAvailable,
    isRecording,
    isRecordingActive: () => isRecording,
    isProcessing: status === "uploading",
    duration: dictation.duration,
    problem: problemText(status, dictation.startError !== null),
    canRetry: status === "failed" || status === "empty",
    start,
    stop,
    cancel,
    retry: dictation.retryDictation,
  };
}

export type CommentDictation = ReturnType<typeof useCommentDictation>;
