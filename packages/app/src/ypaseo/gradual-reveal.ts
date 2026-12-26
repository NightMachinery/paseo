// YPaseo fork: see YPASEO.md (Show more). A long sidebar group used to mount all its rows in one
// commit, which froze a phone for seconds with nothing to show for the press. Now a press shows
// progress at once and the rows follow a few at a time, so the list stays usable meanwhile.
import { useEffect, useState } from "react";

/** Rows mounted per step. */
export const REVEAL_STEP = 10;
/** A group this short is quick to show whole. */
const REVEAL_AT_ONCE = 30;
/** The pause between steps, in which touches and scrolling are handled. */
const REVEAL_PAUSE_MS = 16;

export interface RevealProgress {
  shown: number;
  total: number;
}

/** How many rows to show past the collapsed limit; "all" once they are all there. */
export type Revealed = number | "all";

export function nextRevealed(revealed: number, total: number): Revealed {
  const next = revealed + REVEAL_STEP;
  return next >= total ? "all" : next;
}

export function useGradualReveal(expanded: boolean, total: number): Revealed {
  const [filled, setRevealed] = useState<Revealed>(0);
  if (!expanded && filled !== 0) {
    setRevealed(0);
  }
  const revealed = total <= REVEAL_AT_ONCE ? "all" : filled;
  useEffect(() => {
    if (!expanded || revealed === "all") return undefined;
    const timer = setTimeout(() => setRevealed(nextRevealed(revealed, total)), REVEAL_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [expanded, revealed, total]);
  return expanded ? revealed : 0;
}
