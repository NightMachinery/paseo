// YPaseo fork: see YPASEO.md ("Reading place"). Finds the row of a saved place in the rows a chat
// shows now: a turn may have folded, or the chat may have been read afresh from the host.
import type { ReadingRowReplacements } from "@/agent-stream/reading-anchor";
import type { StreamItem } from "@/types/stream";
import type { ReadingPlace, RowPlace } from "./store";

type Row = Pick<StreamItem, "id" | "timelineCursor">;

/** Null when the place is not among the rows, which may still be further up. */
export function findPlace(
  place: ReadingPlace,
  rows: readonly Row[],
  replacements?: ReadingRowReplacements,
): RowPlace | null {
  if (rows.some((row) => row.id === place.rowId)) {
    return { rowId: place.rowId, offset: place.offset };
  }
  const replacement = replacements?.get(place.rowId);
  if (replacement !== undefined && rows.some((row) => row.id === replacement)) {
    return { rowId: replacement, offset: 0 };
  }
  const { epoch, seq } = place;
  if (epoch === null || seq === null) return null;
  const placed = rows.filter((row) => row.timelineCursor?.epoch === epoch);
  const first = placed[0]?.timelineCursor;
  if (!first || first.anchorSeq > seq) return null;
  // The row that covers it, else the one after it; a place past every row was at the end.
  const covering = placed.find((row) => row.timelineCursor!.seq >= seq);
  return covering ? { rowId: covering.id, offset: 0 } : null;
}

/** Whether older history could bring the place: the same timeline, before what is loaded. */
export function isPlaceAbove(place: ReadingPlace, rows: readonly Row[]): boolean {
  if (place.epoch === null || place.seq === null) return false;
  const first = rows.find((row) => row.timelineCursor !== undefined)?.timelineCursor;
  return first?.epoch === place.epoch && first.anchorSeq > place.seq;
}
