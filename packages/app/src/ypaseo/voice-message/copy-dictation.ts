// YPaseo fork: see YPASEO.md (voice messages). Copies the audio of a dictation kept on this device.
import { useCallback, useMemo } from "react";
import { getDictationRecordingStore, type DictationRecording } from "@/dictation/recordings";
import { useCopyAudio } from "./sheet";
import { voiceFile, type VoiceFile } from "./voice-file";

export function useCopyDictation({
  id,
  createdAt,
  durationMs,
  outcome,
}: DictationRecording): () => Promise<void> {
  const transcript = outcome.kind === "transcribed" ? outcome.text : undefined;
  const voice = useMemo<Omit<VoiceFile, "bytes">>(() => {
    const { bytes: _, ...about } = voiceFile({ segments: [], transcript }, new Date(createdAt));
    return { ...about, durationMs };
  }, [createdAt, durationMs, transcript]);
  const load = useCallback(async () => {
    const segments = await getDictationRecordingStore().loadSegments(id);
    if (!segments?.length) throw new Error("Its audio is no longer on this device.");
    return voiceFile({ segments });
  }, [id]);
  return useCopyAudio(voice, load);
}
