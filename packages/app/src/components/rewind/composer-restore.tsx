import type { ComposerTextSource } from "@/composer/text-source";
import { useRewindDialog } from "@/ypaseo/rewind-dialog"; // YPaseo fork: see YPASEO.md
import { clearRewoundText } from "@/ypaseo/rewind"; // YPaseo fork: see YPASEO.md
import type { AttachmentMetadata, UserComposerAttachment } from "@/attachments/types";
import type { AgentInputDraft } from "@/composer/draft/input-draft";
import type { UserMessageItem } from "@/types/stream";
import { useRef, createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

type RewoundMessage = Pick<UserMessageItem, "text" | "attachments"> & {
  images?: AttachmentMetadata[];
};

interface RewindComposerRestoreContextValue {
  confirm: ReturnType<typeof useRewindDialog>["confirm"];
  completeUndo: (text: string | null) => void;
  completeRewind: (message: RewoundMessage) => void;
}

interface RewindComposerRestoreProviderProps {
  textSource: ComposerTextSource;
  setText: AgentInputDraft["replaceText"];
  setAttachments: AgentInputDraft["setAttachments"];
  restoreIfEmpty: AgentInputDraft["restoreIfEmpty"];
  onRewindComplete: (restoredComposerText: boolean) => void;
  children: ReactNode;
}

const RewindComposerRestoreContext = createContext<RewindComposerRestoreContextValue | null>(null);

function attachmentKey(attachment: UserComposerAttachment): string {
  switch (attachment.kind) {
    case "image":
      return "image:" + attachment.metadata.id;
    case "file":
      return "file:" + attachment.attachment.id;
    case "agent_attachment":
      return "agent:" + JSON.stringify(attachment.attachment);
    default:
      return JSON.stringify(attachment);
  }
}

export function composeRewoundAttachments(message: RewoundMessage): UserComposerAttachment[] {
  const attachments: UserComposerAttachment[] = (message.images ?? []).map((metadata) => ({
    kind: "image",
    metadata,
  }));
  for (const attachment of message.attachments ?? []) {
    if (attachment.type === "uploaded_file") {
      attachments.push({ kind: "file", attachment });
    } else {
      attachments.push({ kind: "agent_attachment", attachment });
    }
  }
  return attachments;
}

export function RewindComposerRestoreProvider({
  textSource,
  setText,
  setAttachments,
  restoreIfEmpty,
  onRewindComplete,
  children,
}: RewindComposerRestoreProviderProps) {
  // YPaseo fork: see YPASEO.md
  const inserted = useRef<string | null>(null);
  const restoredAttachments = useRef(new Set<string>());
  const completeUndo = useCallback(
    (text: string | null) => {
      const previous = restoredAttachments.current;
      if (previous.size)
        setAttachments((all) => all.filter((item) => !previous.has(attachmentKey(item))));
      restoredAttachments.current = new Set();
      if (clearRewoundText(textSource.getSnapshot(), inserted.current, text)) setText("");
      inserted.current = null;
    },
    [textSource, setText, setAttachments],
  );
  const completeRewind = useCallback(
    (message: RewoundMessage) => {
      const attachments = composeRewoundAttachments(message);
      const restored = restoreIfEmpty({
        text: message.text,
        attachments,
      });
      inserted.current = restored ? message.text : null;
      restoredAttachments.current = restored ? new Set(attachments.map(attachmentKey)) : new Set();
      onRewindComplete(restored && message.text.length > 0);
    },
    [onRewindComplete, restoreIfEmpty],
  );

  const { confirm, sheet } = useRewindDialog();
  const value = useMemo(
    () => ({ completeRewind, completeUndo, confirm }),
    [completeRewind, completeUndo, confirm],
  );

  return (
    <RewindComposerRestoreContext.Provider value={value}>
      {children}
      {sheet}
    </RewindComposerRestoreContext.Provider>
  );
}

export function useRewindComposerRestore(): RewindComposerRestoreContextValue | null {
  return useContext(RewindComposerRestoreContext);
}
