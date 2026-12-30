// YPaseo fork: see YPASEO.md (voice messages). Recordings on their way into the text box.
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { resolveAudioMimeType } from "@/attachments/file-types";
import type { SelectedFile } from "@/attachments/selected-file";
import type { UserComposerAttachment } from "@/attachments/types";
import { useToast } from "@/contexts/toast-api-context";
import { recognizeAudio } from "./audio-clipboard";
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
  nextPendingFileId,
  addFiles,
  send,
}: {
  client: DaemonClient | null;
  setPendingFiles: Dispatch<SetStateAction<PendingFile[]>>;
  nextPendingFileId: RefObject<number>;
  addFiles: (files: UserComposerAttachment[]) => void;
  send: SendVoice;
}) {
  const toast = useToast();

  const upload = useCallback(
    async (audio: VoiceFile, place: (file: UserComposerAttachment) => void) => {
      const pending: PendingFile = {
        id: nextPendingFileId.current++,
        file: { ...audio, readBytes: async () => audio.bytes },
      };
      setPendingFiles((files) => [...files, pending]);
      try {
        if (!client) throw new Error("The host is not connected.");
        place(await uploadVoice(client, audio));
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
        return false;
      } finally {
        setPendingFiles((files) => files.filter((file) => file !== pending));
      }
    },
    [client, nextPendingFileId, setPendingFiles, toast],
  );

  const addAudio = useCallback(
    (audio: VoiceFile) => upload(audio, (file) => addFiles([file])),
    [addFiles, upload],
  );

  const takeVoice = useCallback<TakeVoice>(
    (recording, what) => {
      const audio = voiceFile(recording);
      return what ? upload(audio, (file) => send(file, what)) : addAudio(audio);
    },
    [addAudio, send, upload],
  );

  const addPastedAudio = useCallback(
    async (files: SelectedFile[]) => {
      for (const { fileName, mimeType, readBytes } of files) {
        const type = resolveAudioMimeType({ mimeType, path: fileName }) ?? mimeType;
        const bytes = await readBytes();
        await addAudio(recognizeAudio({ fileName, mimeType: type, bytes }));
      }
    },
    [addAudio],
  );

  return { takeVoice, addAudio, addPastedAudio };
}
