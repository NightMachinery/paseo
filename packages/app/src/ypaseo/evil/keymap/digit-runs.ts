// YPaseo fork: see YPASEO.md. Folds a run of numbered bindings into one row for which-key and
// the binding list: "SPC 1" Workspace 1 ... "SPC 9" Workspace 9 shows as "SPC 1..9" Workspace N.
// The rule is general: at least three chords that share every stroke but a final digit, whose
// digits are consecutive, and whose command ids and labels differ only in that same number.

export const MIN_DIGIT_RUN = 3;

/** A row that can fold: its chord (strokes separated by spaces), label and command (null: a group). */
export interface FoldableRow {
  key: string;
  label: string;
  command: string | null;
}

interface Numbered<T> {
  row: T;
  index: number;
  digit: number;
  group: string;
}

/** text with the standalone number n replaced by N, or null when n is not in it. */
function withoutNumber(text: string, n: number): string | null {
  const pattern = new RegExp(`(?<![0-9])${n}(?![0-9])`);
  return pattern.test(text) ? text.replace(pattern, "N") : null;
}

function numbered<T extends FoldableRow>(row: T, index: number): Numbered<T> | null {
  const strokes = row.key.split(" ");
  const last = strokes[strokes.length - 1];
  if (row.command === null || !/^[0-9]$/.test(last)) {
    return null;
  }
  const digit = Number(last);
  const command = withoutNumber(row.command, digit);
  const label = withoutNumber(row.label, digit);
  if (command === null || label === null) {
    return null;
  }
  const prefix = strokes.slice(0, -1).join(" ");
  return { row, index, digit, group: JSON.stringify([prefix, command, label]) };
}

function isConsecutive(members: readonly Numbered<FoldableRow>[]): boolean {
  return members.every((member, i) => i === 0 || member.digit === members[i - 1].digit + 1);
}

function foldedKey(key: string, first: number, last: number): string {
  const strokes = key.split(" ");
  return [...strokes.slice(0, -1), `${first}..${last}`].join(" ");
}

/**
 * rows with each run of numbered bindings replaced by one row, where the run's first row was. The
 * folded row keeps the first row's fields, with key "<prefix> 1..9" and the number in its label
 * and command written as N.
 */
export function foldDigitRuns<T extends FoldableRow>(rows: readonly T[]): T[] {
  const groups = new Map<string, Numbered<T>[]>();
  rows.forEach((row, index) => {
    const entry = numbered(row, index);
    if (entry) {
      groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
    }
  });
  const replaced = new Map<number, T | null>();
  for (const members of groups.values()) {
    const sorted = [...members].sort((a, b) => a.digit - b.digit);
    if (sorted.length < MIN_DIGIT_RUN || !isConsecutive(sorted)) {
      continue;
    }
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const at = Math.min(...sorted.map((member) => member.index));
    for (const member of sorted) {
      replaced.set(member.index, null);
    }
    replaced.set(at, {
      ...first.row,
      key: foldedKey(first.row.key, first.digit, last.digit),
      label: withoutNumber(first.row.label, first.digit) ?? first.row.label,
      command: withoutNumber(first.row.command ?? "", first.digit),
    });
  }
  const out: T[] = [];
  rows.forEach((row, index) => {
    const swap = replaced.get(index);
    if (swap === undefined) {
      out.push(row);
    } else if (swap !== null) {
      out.push(swap);
    }
  });
  return out;
}
