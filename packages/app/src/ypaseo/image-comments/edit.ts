// YPaseo fork: see YPASEO.md (comments on images). The comments while someone writes them: marks
// that say nothing yet are kept here, and never in the message.
import {
  fraction,
  writtenComments,
  type ImageComments,
  type ImageMark,
} from "@getpaseo/protocol/ypaseo/image-comments";

export const WHOLE = "whole";

export interface EditedMark extends ImageMark {
  id: string;
}

export interface CommentEdit {
  whole: string;
  marks: readonly EditedMark[];
  /** Whose text is being written: the whole image, a mark by its id, or nothing. */
  open: string | null;
  /** Names the next mark. */
  next: number;
}

/** A press on the image: where, and how large the image is on the screen just then. */
export interface ImagePress {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A finger this close to a mark means the mark. */
const MARK_REACH = 24;

export function startEdit(comments: ImageComments | undefined): CommentEdit {
  const marks = (comments?.marks ?? []).map(({ x, y, text }, index) => ({
    id: `mark-${index}`,
    x,
    y,
    text,
  }));
  return { whole: comments?.whole ?? "", marks, open: null, next: marks.length };
}

/** Leaving a mark that says nothing removes it. */
function withoutEmpty(edit: CommentEdit, except: string | null): readonly EditedMark[] {
  return edit.marks.filter((mark) => mark.text.trim() || mark.id === except);
}

export const openComment = (edit: CommentEdit, open: string | null): CommentEdit => ({
  ...edit,
  marks: withoutEmpty(edit, open),
  open,
});

/** Opens the mark that was pressed; elsewhere, puts a new one. */
export function pressImage(edit: CommentEdit, press: ImagePress): CommentEdit {
  let pressed: { id: string; distance: number } | null = null;
  for (const { id, x, y } of edit.marks) {
    const distance = Math.hypot((x - press.x) * press.width, (y - press.y) * press.height);
    if (distance <= MARK_REACH && distance < (pressed?.distance ?? Infinity)) {
      pressed = { id, distance };
    }
  }
  if (pressed) return openComment(edit, pressed.id);
  const id = `mark-${edit.next}`;
  const mark = { id, x: fraction(press.x), y: fraction(press.y), text: "" };
  return { ...edit, marks: [...withoutEmpty(edit, null), mark], open: id, next: edit.next + 1 };
}

export const textOf = (edit: CommentEdit, id: string | null): string =>
  id === WHOLE ? edit.whole : (edit.marks.find((mark) => mark.id === id)?.text ?? "");

export function writeText(edit: CommentEdit, id: string, text: string): CommentEdit {
  if (id === WHOLE) return { ...edit, whole: text };
  return { ...edit, marks: edit.marks.map((mark) => (mark.id === id ? { ...mark, text } : mark)) };
}

export const removeComment = (edit: CommentEdit, id: string): CommentEdit => ({
  ...edit,
  whole: id === WHOLE ? "" : edit.whole,
  marks: withoutEmpty(edit, null).filter((mark) => mark.id !== id),
  open: null,
});

/** What goes with the message; null when nothing was written. */
export const writtenIn = (edit: CommentEdit, source?: string): ImageComments | null =>
  writtenComments({
    whole: edit.whole,
    marks: edit.marks.map(({ x, y, text }) => ({ x, y, text })),
    source,
  });

export const countOf = (comments: ImageComments | null | undefined): number =>
  (comments?.whole ? 1 : 0) + (comments?.marks?.length ?? 0);
