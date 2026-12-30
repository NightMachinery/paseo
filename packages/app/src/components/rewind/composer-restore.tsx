import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import type { UserComposerAttachment } from "@/attachments/types";
import type { AgentInputDraft } from "@/composer/draft/input-draft";
import type { ComposerTextSource } from "@/composer/text-source";
import { useRewindDialog } from "@/ypaseo/rewind-dialog"; // YPaseo fork: see YPASEO.md
import { clearRewoundText } from "@/ypaseo/rewind"; // YPaseo fork: see YPASEO.md
import { useRef, createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

interface RewindComposerRestoreContextValue {
  completeRewind: (text: string, voice?: UploadedFileAttachment[]) => void;
  confirm: ReturnType<typeof useRewindDialog>["confirm"];
  completeUndo: (text: string | null) => void; // YPaseo fork: see YPASEO.md
}

interface RewindComposerRestoreProviderProps {
  textSource: ComposerTextSource;
  setText: (text: string) => void;
  setAttachments?: AgentInputDraft["setAttachments"]; // YPaseo fork: see YPASEO.md (voice messages)
  onRewindComplete: (restoredComposerText: boolean) => void;
  children: ReactNode;
}

const RewindComposerRestoreContext = createContext<RewindComposerRestoreContextValue | null>(null);

function withoutVoice(all: UserComposerAttachment[], voice: readonly UploadedFileAttachment[]) {
  const ids = new Set(voice.map(({ id }) => id));
  return all.filter((each) => each.kind !== "file" || !ids.has(each.attachment.id));
}

export function restoreComposerTextIfEmpty(input: {
  currentText: string;
  rewoundText: string;
}): string {
  if (input.currentText.length > 0) {
    return input.currentText;
  }
  return input.rewoundText;
}

export function RewindComposerRestoreProvider({
  textSource,
  setText,
  setAttachments,
  onRewindComplete,
  children,
}: RewindComposerRestoreProviderProps) {
  // YPaseo fork: see YPASEO.md
  const inserted = useRef<string | null>(null);
  const restoredVoice = useRef<UploadedFileAttachment[]>([]);
  const completeUndo = useCallback(
    (text: string | null) => {
      const voice = restoredVoice.current;
      if (voice.length) setAttachments?.((all) => withoutVoice(all, voice));
      restoredVoice.current = [];
      if (clearRewoundText(textSource.getSnapshot(), inserted.current, text)) setText("");
      inserted.current = null;
    },
    [textSource, setText, setAttachments],
  );
  const completeRewind = useCallback(
    (rewoundText: string, voice: UploadedFileAttachment[] = []) => {
      // YPaseo fork: see YPASEO.md (voice messages).
      restoredVoice.current = voice;
      if (voice.length) {
        const files = voice.map((attachment) => ({ kind: "file" as const, attachment }));
        setAttachments?.((all) => [...withoutVoice(all, voice), ...files]);
      }
      const currentText = textSource.getSnapshot();
      const nextText = restoreComposerTextIfEmpty({
        currentText: currentText,
        rewoundText,
      });
      const restoredComposerText = nextText !== currentText;
      inserted.current = restoredComposerText ? nextText : null; // YPaseo fork: see YPASEO.md
      if (restoredComposerText) {
        setText(nextText);
      }
      onRewindComplete(restoredComposerText);
    },
    [onRewindComplete, setAttachments, setText, textSource],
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
