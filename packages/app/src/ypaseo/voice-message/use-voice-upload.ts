// YPaseo fork: see YPASEO.md (voice messages). Recordings on their way into the text box.
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { resolveAudioMimeType } from "@/attachments/file-types";
import type { SelectedFile } from "@/attachments/selected-file";
import type { UserComposerAttachment } from "@/attachments/types";
import { useToast } from "@/contexts/toast-api-context";
import { recognizeAudio } from "./audio-clipboard";
import { keepLateWords } from "./late-words";
import { uploadVoice, voiceFile, type VoiceFile, type VoiceRecording } from "./voice-file";

/** What goes along when a dictation is accepted with "send". */
export interface VoiceSend {
  text: string;
  forceSend?: boolean;
}

export type SendVoice = (file: UserComposerAttachment, what: VoiceSend) => void;
export type TakeVoice = (recording: VoiceRecording, send: VoiceSend | null) => Promise<boolean>;

interface PendingFile {
  id: number;
  file: SelectedFile;
  targetKey: string;
}

/** Pasted recordings apart from other files, for a model that hears. */
export function splitPasted<F extends { type: string; name: string }>(files: F[], hears: boolean) {
  const isRecording = ({ type, name }: F) =>
    hears && resolveAudioMimeType({ mimeType: type, path: name }) !== null;
  return {
    recordings: files.filter(isRecording),
    others: files.filter((file) => !isRecording(file)),
  };
}

export function useVoiceUpload({
  client,
  setPendingFiles,
  targetKey,
  nextPendingFileId,
  addFiles,
  send,
}: {
  client: DaemonClient | null;
  setPendingFiles: Dispatch<SetStateAction<PendingFile[]>>;
  targetKey: string;
  nextPendingFileId: RefObject<number>;
  addFiles: (files: UserComposerAttachment[]) => void;
  send: SendVoice;
}) {
  const toast = useToast();

  const upload = useCallback(
    async (
      audio: VoiceFile,
      place: (file: UserComposerAttachment) => void,
      words?: Promise<string>,
    ) => {
      const pending: PendingFile = {
        id: nextPendingFileId.current++,
        targetKey,
        file: { ...audio, readBytes: async () => audio.bytes },
      };
      setPendingFiles((files) => [...files, pending]);
      try {
        if (!client) throw new Error("The host is not connected.");
        const file = await uploadVoice(client, audio, Boolean(words));
        if (words) void keepLateWords(client, file.attachment, words);
        place(file);
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
        return false;
      } finally {
        setPendingFiles((files) => files.filter((file) => file !== pending));
      }
    },
    [client, nextPendingFileId, setPendingFiles, targetKey, toast],
  );

  const addAudio = useCallback(
    (audio: VoiceFile, words?: Promise<string>) => upload(audio, (file) => addFiles([file]), words),
    [addFiles, upload],
  );

  const takeVoice = useCallback<TakeVoice>(
    (recording, what) => {
      const audio = voiceFile(recording);
      const { words } = recording;
      return what ? upload(audio, (file) => send(file, what), words) : addAudio(audio, words);
    },
    [addAudio, send, upload],
  );

  const addPastedAudio = useCallback(
    async (files: SelectedFile[]) => {
      for (const { fileName, mimeType, readBytes } of files) {
        const type = resolveAudioMimeType({ mimeType, path: fileName }) ?? mimeType;
        const bytes = await readBytes(25 * 1024 * 1024);
        await addAudio(recognizeAudio({ fileName, mimeType: type, bytes }));
      }
    },
    [addAudio],
  );

  return { takeVoice, addAudio, addPastedAudio };
}
