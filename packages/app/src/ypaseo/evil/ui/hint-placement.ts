// YPaseo fork: see YPASEO.md. Where each link hint tag goes, as a pure function of rectangles, so
// it is unit-tested without a DOM. The evilify skill wants a tag anchored at its target's leading
// edge without hiding the target's label where there is room. So a tag tries, in order:
//   1. beside the target, just outside its leading edge (it overlaps the edge by a few pixels);
//   2. straddling the leading edge, when that leaves the label clear;
//   3. inside the target, in front of its label (over the icon, if any, never the label);
//   4. the target's top-left corner (or in front of its label), slid along the row past the tags
//      already there, then on the line above or below the target, and further out.
// No tag ever overlaps another or leaves the bounds: a tag that finds no free place at all is
// dropped (null), which on a real page does not happen. Steps 1 and 2 also keep clear of other
// targets. Targets come nearest first (the order of the labels), so the nearest targets get the
// best places.

export interface HintBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface HintTarget {
  /** The target's visible rectangle, in viewport pixels. */
  box: HintBox;
  /** Where the target's own text begins (x), when it has text; null when it has none. */
  textLeft: number | null;
}

export interface HintTagPlace {
  x: number;
  y: number;
}

/** The tag's height: 11 px text at line height 1.5 plus a 1 px border each side. */
export const HINT_TAG_HEIGHT = 18;
/** How far a tag beside its target overlaps the target's edge, so it reads as attached. */
const BESIDE_OVERLAP = 3;
/** Space kept between a tag and the label it stands in front of. */
const LABEL_GAP = 2;
/** Space kept between two tags. */
const TAG_GAP = 2;
/** How many rows above and below the target the last step tries. */
const FALLBACK_ROWS = 6;

/** The tag's width for a label: 11 px bold monospace capitals, 4 px padding, 1 px borders. */
export function hintTagWidth(label: string): number {
  return Math.ceil(label.length * 7 + 10);
}

function intersects(a: HintBox, b: HintBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function contains(outer: HintBox, inner: HintBox): boolean {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom
  );
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

function tagBox(x: number, y: number, width: number, height: number): HintBox {
  return { left: x, top: y, right: x + width, bottom: y + height };
}

function grown(box: HintBox, by: number): HintBox {
  return { left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by };
}

/** The tag's top: centred on a short target, on the first line of a tall one. */
function tagTop(box: HintBox, bounds: HintBox, tagHeight: number): number {
  const height = box.bottom - box.top;
  const top = height <= tagHeight * 2 ? box.top + (height - tagHeight) / 2 : box.top + 4;
  return clamp(Math.round(top), bounds.top, bounds.bottom - Math.ceil(tagHeight));
}

/**
 * Places one tag per target, or null for a target outside the bounds. `labels[i]` belongs to
 * `targets[i]`; both come nearest first.
 */
export function placeHintTags(input: {
  targets: readonly (HintTarget | null)[];
  labels: readonly string[];
  bounds: HintBox;
  /** Whether a box outside every target shows no text (the DOM side reads the page); a tag
   * beside its target must not hide a neighbour's words. Defaults to always free. */
  isFree?: (box: HintBox) => boolean;
  /** The tag's rendered size for a label (the DOM side measures it); defaults to the estimate. */
  tagSize?: (label: string) => { width: number; height: number };
}): (HintTagPlace | null)[] {
  const { targets, labels, bounds, isFree = () => true } = input;
  const sizeOf =
    input.tagSize ?? ((label: string) => ({ width: hintTagWidth(label), height: HINT_TAG_HEIGHT }));
  const placed: HintBox[] = [];
  const others = targets.map((target) => target?.box ?? null);

  function isClear(candidate: HintBox, own: HintBox): boolean {
    if (candidate.left < bounds.left || candidate.right > bounds.right) return false;
    if (placed.some((tag) => intersects(grown(tag, TAG_GAP), candidate))) return false;
    // Only the part of the tag outside its own target can hide another target. A target that
    // holds this one (a row around its button) does not count.
    const outside = { ...candidate, right: Math.min(candidate.right, own.left) };
    if (outside.right <= outside.left) return true;
    const hidesTarget = others.some(
      (other) =>
        other !== null && other !== own && !contains(other, own) && intersects(other, outside),
    );
    return !hidesTarget && isFree(outside);
  }

  return targets.map((target, index) => {
    if (!target || !intersects(target.box, bounds)) {
      return null;
    }
    const { box, textLeft } = target;
    const { width, height } = sizeOf(labels[index] ?? "");
    const y = tagTop(box, bounds, height);
    const labelClear = (x: number) => textLeft === null || x + width < textLeft;
    // Beside the target, ending before its text when the text starts right at its edge.
    const beside = Math.min(
      box.left - width + BESIDE_OVERLAP,
      textLeft === null ? Number.POSITIVE_INFINITY : textLeft - width - 1,
    );
    for (const x of [Math.round(beside), Math.round(box.left - width / 2)]) {
      const tag = tagBox(x, y, width, height);
      if (labelClear(x) && isClear(tag, box)) {
        placed.push(tag);
        return { x, y };
      }
    }
    const beforeLabel = textLeft === null ? null : Math.round(textLeft - LABEL_GAP - width);
    const x =
      beforeLabel !== null && beforeLabel >= box.left && beforeLabel >= bounds.left
        ? beforeLabel
        : Math.round(box.left);
    const spot = freeSpot(x, rowsFor(y, box, height), width, height);
    if (spot) {
      placed.push(tagBox(spot.x, spot.y, width, height));
    }
    return spot;
  });

  /** The rows to try, nearest first: the tag's own, the lines just above and below the target,
   * then further out; only rows inside the bounds. */
  function rowsFor(y: number, box: HintBox, height: number): number[] {
    const step = Math.ceil(height) + TAG_GAP;
    const rows = [y, Math.round(box.top) - step, Math.round(box.bottom) + TAG_GAP];
    for (let k = 1; k <= FALLBACK_ROWS; k++) {
      rows.push(rows[1] - k * step, rows[2] + k * step);
    }
    return rows.filter((row) => row >= bounds.top && row + height <= bounds.bottom);
  }

  /** The first place on these rows, starting at x and sliding right, then left, past the tags
   * already placed, that overlaps no tag and stays inside the bounds. */
  function freeSpot(
    x: number,
    rows: readonly number[],
    width: number,
    height: number,
  ): HintTagPlace | null {
    const start = clamp(x, bounds.left, bounds.right - width);
    for (const y of rows) {
      for (const direction of [1, -1]) {
        let at = start;
        for (let tries = 0; tries <= placed.length; tries++) {
          if (at < bounds.left || at + width > bounds.right) break;
          const tag = tagBox(at, y, width, height);
          const hit = placed.find((other) => intersects(grown(other, TAG_GAP), tag));
          if (!hit) return { x: at, y };
          at =
            direction > 0 ? Math.ceil(hit.right) + TAG_GAP : Math.floor(hit.left) - TAG_GAP - width;
        }
      }
    }
    return null;
  }
}
