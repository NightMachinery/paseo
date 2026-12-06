// YPaseo fork: see YPASEO.md. The one list-motion handler every evil list cursor uses (sidebar
// rows, the file tree, changed files): j/k, first and last, half pages, sections, counts. Pure:
// it sees the rows as keys and section ids and returns the row the cursor lands on. The cursor is
// kept by key, so a list that re-renders or reorders under it keeps the same row.

export type ListMotion =
  | "down"
  | "up"
  | "first"
  | "last"
  | "half-down"
  | "half-up"
  | "section-next"
  | "section-prev";

export interface ListSnapshot {
  /** One stable key per row, in the order shown. */
  keys: readonly string[];
  /** Section id per row (the project group a sidebar row sits in); same length as keys. */
  sections: readonly string[];
}

export interface ListCursor {
  key: string;
  /** Where the row was last seen; used when its key has gone from the list. */
  index: number;
}

/** The row index the cursor is on now: by key, else the nearest to where it was, else -1. */
export function resolveCursor(list: ListSnapshot, cursor: ListCursor | null): number {
  if (!cursor || list.keys.length === 0) {
    return -1;
  }
  const byKey = list.keys.indexOf(cursor.key);
  if (byKey >= 0) {
    return byKey;
  }
  return Math.min(Math.max(cursor.index, 0), list.keys.length - 1);
}

function clamp(index: number, length: number): number {
  return Math.min(Math.max(index, 0), length - 1);
}

function sectionStart(sections: readonly string[], index: number): number {
  let at = index;
  while (at > 0 && sections[at - 1] === sections[index]) {
    at -= 1;
  }
  return at;
}

function nextSection(sections: readonly string[], index: number): number {
  for (let at = index + 1; at < sections.length; at += 1) {
    if (sections[at] !== sections[index]) {
      return at;
    }
  }
  // No section below: the last row, as Vim's } stops at the end of the file.
  return sections.length - 1;
}

function previousSection(sections: readonly string[], index: number): number {
  const start = sectionStart(sections, index);
  if (start < index) {
    return start;
  }
  return start > 0 ? sectionStart(sections, start - 1) : start;
}

export interface MoveInput {
  list: ListSnapshot;
  /** The current row index, -1 when there is no cursor yet. */
  from: number;
  motion: ListMotion;
  count: number;
  /** Rows in half a visible page, at least 1. */
  halfPage: number;
}

/** The row index a motion lands on, or -1 for an empty list. With no cursor, j and k start at
 * the first and last row instead of moving. */
export function moveCursor(input: MoveInput): number {
  const { list, from, motion, count, halfPage } = input;
  const length = list.keys.length;
  if (length === 0) {
    return -1;
  }
  const times = Math.max(1, count);
  if (motion === "first") return 0;
  if (motion === "last") return length - 1;
  if (from < 0) {
    return motion === "up" || motion === "half-up" || motion === "section-prev" ? length - 1 : 0;
  }
  if (motion === "down") return clamp(from + times, length);
  if (motion === "up") return clamp(from - times, length);
  if (motion === "half-down") return clamp(from + times * Math.max(1, halfPage), length);
  if (motion === "half-up") return clamp(from - times * Math.max(1, halfPage), length);
  let at = from;
  for (let step = 0; step < times; step += 1) {
    at =
      motion === "section-next"
        ? nextSection(list.sections, at)
        : previousSection(list.sections, at);
  }
  return at;
}

/** "3/17" for the status line: a one-based position and the row count. */
export function positionText(index: number, total: number): string {
  return `${index + 1}/${total}`;
}

/** How a list gained its region: by a key (M-1, SPC w 1, ...) or by a pointer press, with the
 * index of the pressed row (-1 when the press was not on a row). */
export type CursorStartCause = { kind: "key" } | { kind: "press"; pressed: number };

/**
 * Where the cursor starts when a list gains its region, and whether the list scrolls to it. A key
 * puts it on the active row (else the first) and scrolls there. A pointer press never scrolls,
 * because a scroll between press and release moves the row out from under the pointer and the
 * click is lost: the cursor goes to the pressed row, else to the active row where it is.
 */
export function cursorStart(
  active: number,
  cause: CursorStartCause,
): { index: number; scroll: boolean } {
  if (cause.kind === "press") {
    return { index: cause.pressed >= 0 ? cause.pressed : Math.max(0, active), scroll: false };
  }
  return { index: Math.max(0, active), scroll: true };
}
