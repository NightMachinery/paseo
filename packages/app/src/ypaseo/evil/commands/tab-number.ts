// YPaseo fork: see YPASEO.md. A count on `g t` goes to that tab of the focused pane (`3gt`: the
// third), as Vim's count on gt does.

/** Where a counted `g t` goes: the tab's 1-based index, or the last when n is past it. */
export interface TabNumberTarget {
  index: number;
  /** Whether n was past the last tab, so the target is the last tab instead. */
  clamped: boolean;
}

/** The nth tab of a pane with `total` tabs, counted from 1. Null when the pane has no tab. */
export function tabNumberTarget(n: number, total: number): TabNumberTarget | null {
  if (total < 1) {
    return null;
  }
  const wanted = Math.max(1, Math.floor(n));
  return wanted > total ? { index: total, clamped: true } : { index: wanted, clamped: false };
}

/** What a counted `g t` should say, or null when it went where you asked. */
export function tabNumberFeedback(target: TabNumberTarget): string | null {
  if (!target.clamped) {
    return null;
  }
  return target.index === 1
    ? "Only 1 tab: went to it"
    : `Only ${target.index} tabs: went to the last`;
}
