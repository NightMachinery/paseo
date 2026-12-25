// YPaseo fork: see YPASEO.md. Where the caret was in each unsent message. The app unloads the
// message box of a tab or workspace not used lately (and all of them when it restarts) and later
// builds it again from the draft, which holds the text and not the caret: the browser then puts it
// at the start, so `i`, a Normal-mode paste or an inserted agent id landed before the text. The
// caret is saved when a box goes away and put back when it returns. With none saved, or for a text
// that changed meanwhile, it goes to the end. Web and desktop only; phones place it themselves.
import { useLayoutEffect, useRef } from "react";
import { isWeb } from "@/constants/platform";

export interface CaretSelection {
  start: number;
  end: number;
}

interface SavedCaret extends CaretSelection {
  /** The length of the text it was in, to notice another text. */
  length: number;
}

type CaretStorage = Pick<Storage, "getItem" | "setItem">;

export const DRAFT_CARETS_KEY = "ypaseo-draft-carets";
/** The most recently left drafts whose caret is kept. */
export const MAX_DRAFT_CARETS = 200;

function isSavedCaret(value: unknown): value is SavedCaret {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { start, end, length } = value as Record<string, unknown>;
  return [start, end, length].every((part) => Number.isInteger(part) && Number(part) >= 0);
}

function readCarets(storage: CaretStorage): Map<string, SavedCaret> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(DRAFT_CARETS_KEY) ?? "[]");
    const entries = Array.isArray(parsed) ? parsed : [];
    return new Map(
      entries.filter(
        (entry): entry is [string, SavedCaret] =>
          Array.isArray(entry) && typeof entry[0] === "string" && isSavedCaret(entry[1]),
      ),
    );
  } catch {
    return new Map();
  }
}

/** Saves a draft's caret. One at the end is the default, so it is not stored; an empty box may be
 * a draft still loading, so it changes nothing. */
export function rememberCaret(
  storage: CaretStorage,
  draftKey: string,
  text: string,
  selection: CaretSelection,
): void {
  if (text === "") {
    return;
  }
  const carets = readCarets(storage);
  const known = carets.delete(draftKey);
  const atEnd = selection.start === text.length && selection.end === text.length;
  if (atEnd && !known) {
    return;
  }
  if (!atEnd) {
    carets.set(draftKey, {
      start: selection.start,
      end: selection.end,
      length: text.length,
    });
  }
  try {
    storage.setItem(DRAFT_CARETS_KEY, JSON.stringify([...carets].slice(-MAX_DRAFT_CARETS)));
  } catch {
    // Storage is full or off: the caret goes to the end next time.
  }
}

/** Where the caret goes in a draft shown again: where it was, or the end of the text. */
export function recallCaret(storage: CaretStorage, draftKey: string, text: string): CaretSelection {
  const saved = readCarets(storage).get(draftKey);
  if (
    !saved ||
    saved.length !== text.length ||
    saved.start > saved.end ||
    saved.end > text.length
  ) {
    return { start: text.length, end: text.length };
  }
  return { start: saved.start, end: saved.end };
}

/** recallCaret for the app's own storage; null where the platform places the caret itself. */
export function draftCaretFor(draftKey: string | undefined, text: string): CaretSelection | null {
  return isWeb && draftKey && typeof localStorage !== "undefined"
    ? recallCaret(localStorage, draftKey, text)
    : null;
}

interface DraftCaretBox {
  read: () => { text: string; selection: CaretSelection };
  place: (selection: CaretSelection) => void;
}

/** Puts a draft's caret back when its box is built and saves it when the box or the page goes. */
export function useDraftCaret(draftKey: string | undefined, box: DraftCaretBox): void {
  const boxRef = useRef(box);
  boxRef.current = box;
  useLayoutEffect(() => {
    if (!isWeb || !draftKey || typeof localStorage === "undefined") {
      return;
    }
    const { text } = boxRef.current.read();
    if (text !== "") {
      boxRef.current.place(recallCaret(localStorage, draftKey, text));
    }
    const save = () => {
      const now = boxRef.current.read();
      rememberCaret(localStorage, draftKey, now.text, now.selection);
    };
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") save();
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", saveWhenHidden);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", saveWhenHidden);
      save();
    };
  }, [draftKey]);
}
