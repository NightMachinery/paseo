// YPaseo fork: see YPASEO.md. Which workspace `n` and `N` go to: the next or previous one that
// needs the user, in sidebar order, wrapping. Pure; attention.web.ts reads the order and the
// status buckets (the same ones the sidebar's status dots show) and navigates.

/** The sidebar's status buckets (utils/sidebar-agent-state.ts). */
export type AttentionBucket =
  | "needs_input"
  | "failed"
  | "running"
  | "waiting"
  | "attention"
  | "done"
  | "disconnected";

/** Waiting for a permission or an answer, finished and unread, or failed. */
export function needsAttention(bucket: AttentionBucket): boolean {
  return bucket === "needs_input" || bucket === "attention" || bucket === "failed";
}

export interface AttentionInput {
  /** Workspace keys in sidebar order. */
  order: readonly string[];
  bucketOf(key: string): AttentionBucket | null;
  /** The workspace shown now, or null. */
  current: string | null;
  /** 1 for n, -1 for N; a count repeats the step. */
  direction: 1 | -1;
  count: number;
}

/** The workspace key to go to, or null when none needs attention. With the current workspace
 * outside the order, n starts from the top and N from the bottom. */
export function attentionTarget(input: AttentionInput): string | null {
  const { order, bucketOf, current, direction } = input;
  const flagged = order.filter((key) => {
    const bucket = bucketOf(key);
    return bucket !== null && needsAttention(bucket);
  });
  if (flagged.length === 0) {
    return null;
  }
  const at = current === null ? -1 : order.indexOf(current);
  let index = -1;
  if (at < 0) {
    index = direction === 1 ? 0 : flagged.length - 1;
  } else {
    // The first flagged workspace after (or before) the current one, wrapping.
    const after = flagged.findIndex((key) => order.indexOf(key) > at);
    const before = flagged.findLastIndex((key) => order.indexOf(key) < at);
    if (direction === 1) {
      index = after >= 0 ? after : 0;
    } else {
      index = before >= 0 ? before : flagged.length - 1;
    }
  }
  const steps = Math.max(1, input.count) - 1;
  const wrapped = (index + direction * steps) % flagged.length;
  return flagged[(wrapped + flagged.length) % flagged.length];
}
