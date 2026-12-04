// YPaseo fork: see YPASEO.md. The pure half of link hints (Avy): label generation, target order
// and what one typed key does to an open set of hints. The DOM half, which finds the targets and
// acts on the one picked, is hints.web.ts.

/** Home row first, then the evilify skill's extra letters, so short labels stay on the home row. */
export const HINT_ALPHABET = "asdfghjklewcmp";

/**
 * `count` labels over `alphabet`, none a prefix of another, shortest first. Breadth first: the
 * shortest label is split into its one-letter extensions until there are enough, so a few targets
 * get single letters and only the rest get two.
 */
export function hintLabels(count: number, alphabet: string = HINT_ALPHABET): string[] {
  if (count <= 0) {
    return [];
  }
  const letters = [...new Set(alphabet)];
  const queue: string[] = [""];
  let expanded = 0;
  while (expanded === 0 || queue.length - expanded < count) {
    const parent = queue[expanded];
    expanded += 1;
    for (const letter of letters) {
      queue.push(parent + letter);
    }
  }
  return queue.slice(expanded, expanded + count);
}

export interface HintPoint {
  x: number;
  y: number;
}

export interface HintCandidate {
  /** The centre of its visible part. */
  centre: HintPoint;
  /** Inside the region keys act on (or the open dialog): it gets the shorter labels. */
  preferred: boolean;
}

/**
 * The order labels are handed out in: preferred targets first, each group nearest the anchor
 * first, so the targets most likely wanted get the shortest labels. Ties keep document order.
 */
export function hintOrder(candidates: readonly HintCandidate[], anchor: HintPoint): number[] {
  const distance = (point: HintPoint) => Math.hypot(point.x - anchor.x, point.y - anchor.y);
  return candidates
    .map((candidate, index) => ({ index, candidate, distance: distance(candidate.centre) }))
    .sort((a, b) => {
      if (a.candidate.preferred !== b.candidate.preferred) {
        return a.candidate.preferred ? -1 : 1;
      }
      return a.distance - b.distance || a.index - b.index;
    })
    .map((entry) => entry.index);
}

export type HintStep =
  | { kind: "cancel" }
  /** The typed prefix changed; tags not starting with it hide. */
  | { kind: "narrow"; typed: string }
  /** A label is complete: act on its target. */
  | { kind: "pick"; label: string }
  /** No label starts with that; the typed prefix stays. */
  | { kind: "miss"; tried: string }
  /** A key hints do not use; swallowed. */
  | { kind: "ignore" };

const CANCEL_STROKES: ReadonlySet<string> = new Set(["ESC", "C-g", "C-["]);

/** What one stroke does while hints are open with `typed` already typed. */
export function hintStep(input: {
  labels: readonly string[];
  typed: string;
  stroke: string;
}): HintStep {
  const { labels, typed, stroke } = input;
  if (CANCEL_STROKES.has(stroke)) {
    return { kind: "cancel" };
  }
  if (stroke === "DEL") {
    return { kind: "narrow", typed: typed.slice(0, -1) };
  }
  if (!/^[A-Za-z]$/.test(stroke)) {
    return { kind: "ignore" };
  }
  const next = typed + stroke.toLowerCase();
  if (labels.includes(next)) {
    return { kind: "pick", label: next };
  }
  if (labels.some((label) => label.startsWith(next))) {
    return { kind: "narrow", typed: next };
  }
  return { kind: "miss", tried: next };
}
