// YPaseo fork: see YPASEO.md ("Follow a reply"). The web viewport's half: whether going to the end
// would move a reply's first line past its place.
import type { RowPlace } from "../reading-place/store";

const TOLERANCE_PX = 1;

/** The offset to stop at, or null where the end is the place to go. */
export function replyStopOffset(input: {
  container: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">;
  place: RowPlace;
  /** The row's top in the content; undefined for a row the chat does not show. */
  rowTop: number | undefined;
}): number | null {
  const { container, place, rowTop } = input;
  if (rowTop === undefined) return null;
  const offset = Math.max(0, rowTop + place.offset);
  // The line is above its place already, so the reader is past it.
  if (offset < container.scrollTop - TOLERANCE_PX) return null;
  const end = container.scrollHeight - container.clientHeight;
  return end > offset + TOLERANCE_PX ? offset : null;
}
