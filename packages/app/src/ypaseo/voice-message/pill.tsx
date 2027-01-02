// YPaseo fork: see YPASEO.md (voice messages). A recording in the text box or in a sent message:
// its length and first words. A tap opens the sheet.
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Mic from "lucide-react-native/icons/mic";
import { withUnistyles } from "react-native-unistyles";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import { getUploadedFilePillContent } from "@/attachments/attachment-pill-content";
import { AttachmentFrame, AttachmentLabel, AttachmentPill } from "@/components/attachment-pill";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { useWithWords } from "./late-words";
import { VoiceSheet, voiceTitle } from "./sheet";
import { readVoice } from "./voice-file";

const ThemedMic = withUnistyles(Mic);
const mutedIcon = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const micIcon = <ThemedMic size={ICON_SIZE.sm} uniProps={mutedIcon} />;

/** What the recordings in the text box can do besides being heard. */
export interface ComposerVoice {
  asText: (index: number, transcript: string) => void;
  /** Whether the model that answers next can hear. */
  heard: boolean;
}

const NOT_HEARD = {
  text: "This chat’s model cannot hear recordings. It gets this text instead.",
  nothing: "This chat’s model cannot hear recordings. Pick one that can, or remove this one.",
};

export const isVoice = (attachment: { type: string; role?: string }): boolean =>
  attachment.type === "uploaded_file" && attachment.role === "audio";

function VoiceLabel({ file }: { file: UploadedFileAttachment }) {
  const { t } = useTranslation();
  const title = voiceTitle(file);
  const words = file.wordsLater ? "Transcribing…" : file.transcript?.replace(/\s+/g, " ").trim();
  return (
    <AttachmentLabel
      icon={micIcon}
      title={title}
      subtitle={words || getUploadedFilePillContent(file, t).subtitle}
    />
  );
}

function useSheet(
  file: UploadedFileAttachment,
  client: Pick<DaemonClient, "readFile"> | null | undefined,
) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const load = useCallback(() => readVoice(client, file), [client, file]);
  return { isOpen, open, sheet: { id: file.path || file.id, voice: file, load, onClose: close } };
}

export function SentVoicePill({
  file,
  client,
}: {
  file: UploadedFileAttachment;
  client: Pick<DaemonClient, "readFile"> | null | undefined;
}) {
  const { isOpen, open, sheet } = useSheet(file, client);
  return (
    <>
      <AttachmentFrame
        onPress={open}
        accessibilityLabel={`${voiceTitle(file)}: open`}
        testID="voice-pill"
      >
        <VoiceLabel file={file} />
      </AttachmentFrame>
      {isOpen ? <VoiceSheet {...sheet} /> : null}
    </>
  );
}

export function ComposerVoicePill({
  serverId,
  file: attached,
  index,
  disabled,
  onRemove,
  removeLabel,
  voice,
}: {
  serverId: string;
  file: UploadedFileAttachment;
  index: number;
  disabled: boolean;
  onRemove: (index: number) => void;
  removeLabel: string;
  voice: ComposerVoice;
}) {
  const client = useHostRuntimeClient(serverId);
  const attachedFiles = useMemo(() => [attached], [attached]);
  const file = useWithWords(client, attachedFiles)[0]!;
  const { isOpen, open, sheet } = useSheet(file, client);
  const remove = useCallback(() => onRemove(index), [index, onRemove]);
  const { transcript } = file;
  const sendAsText = useMemo(
    () => (transcript ? () => voice.asText(index, transcript) : undefined),
    [index, transcript, voice],
  );
  return (
    <>
      <AttachmentPill
        testID="composer-audio-attachment-pill"
        onOpen={open}
        onRemove={remove}
        openAccessibilityLabel={`${voiceTitle(file)}: open`}
        removeAccessibilityLabel={removeLabel}
        disabled={disabled}
      >
        <VoiceLabel file={file} />
      </AttachmentPill>
      {isOpen ? (
        <VoiceSheet
          {...sheet}
          onRemove={remove}
          onSendAsText={sendAsText}
          note={
            voice.heard || file.wordsLater ? undefined : NOT_HEARD[transcript ? "text" : "nothing"]
          }
        />
      ) : null}
    </>
  );
}
