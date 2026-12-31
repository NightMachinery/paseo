// YPaseo fork: see YPASEO.md ("Follow a reply"). Where the reply begins that the reader has not
// seen: the first assistant row after their own last message, or after the last row they saw.
import type { StreamItem } from "@/types/stream";
import type { ReadingPlace } from "../reading-place/store";

/** The last row the reader saw. */
export type SeenRow = Pick<ReadingPlace, "rowId" | "epoch" | "seq">;

function isSeen(row: StreamItem, seen: SeenRow | null): boolean {
  if (!seen) return false;
  if (row.id === seen.rowId) return true;
  // The chat was read afresh from the host, which may name its rows differently.
  const cursor = row.timelineCursor;
  return seen.seq !== null && cursor?.epoch === seen.epoch && cursor.seq <= seen.seq;
}

/** `rowGroups` are the chat's rows in order, as the viewport holds them. */
export function findReplyStart(
  rowGroups: readonly (readonly StreamItem[])[],
  seen: SeenRow | null,
): string | null {
  let start: string | null = null;
  for (let group = rowGroups.length - 1; group >= 0; group -= 1) {
    const rows = rowGroups[group]!;
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const row = rows[index]!;
      // A message from another agent has a sender: the reader did not write it.
      if (isSeen(row, seen) || (row.kind === "user_message" && !row.sender)) return start;
      if (row.kind === "assistant_message") start = row.id;
    }
  }
  return start;
}

export function lastRow(rowGroups: readonly (readonly StreamItem[])[]): SeenRow | null {
  const row = rowGroups.findLast((rows) => rows.length > 0)?.at(-1);
  if (!row) return null;
  const cursor = row.timelineCursor;
  return { rowId: row.id, epoch: cursor?.epoch ?? null, seq: cursor?.seq ?? null };
}
