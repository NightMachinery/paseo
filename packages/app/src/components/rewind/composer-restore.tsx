import type { ComposerTextSource } from "@/composer/text-source";
import { useRewindDialog } from "@/ypaseo/rewind-dialog"; // YPaseo fork: see YPASEO.md
import { clearRewoundText } from "@/ypaseo/rewind"; // YPaseo fork: see YPASEO.md
import { useRef, createContext, useCallback, useContext, useMemo, type ReactNode } from "react";

interface RewindComposerRestoreContextValue {
  completeRewind: (text: string) => void;
  confirm: ReturnType<typeof useRewindDialog>["confirm"];
  completeUndo: (text: string | null) => void; // YPaseo fork: see YPASEO.md
}

interface RewindComposerRestoreProviderProps {
  textSource: ComposerTextSource;
  setText: (text: string) => void;
  onRewindComplete: (restoredComposerText: boolean) => void;
  children: ReactNode;
}

const RewindComposerRestoreContext = createContext<RewindComposerRestoreContextValue | null>(null);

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
  onRewindComplete,
  children,
}: RewindComposerRestoreProviderProps) {
  // YPaseo fork: see YPASEO.md
  const inserted = useRef<string | null>(null);
  const completeUndo = useCallback(
    (text: string | null) => {
      if (clearRewoundText(textSource.getSnapshot(), inserted.current, text)) setText("");
      inserted.current = null;
    },
    [textSource, setText],
  );
  const completeRewind = useCallback(
    (rewoundText: string) => {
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
    [onRewindComplete, setText, textSource],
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
