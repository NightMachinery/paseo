// YPaseo fork: see YPASEO.md ("Reading place"). Where a chat opens instead of at its end, until the
// first layout has brought it there.
import { useRef, type MutableRefObject } from "react";
import type { RowPlace } from "./store";
import type { ReadingPlacePort } from "./use-reading-place";

export function useStartAtRef(
  readingPlace: ReadingPlacePort | undefined,
): MutableRefObject<RowPlace | null> {
  return useRef(readingPlace?.startAt ?? null);
}
