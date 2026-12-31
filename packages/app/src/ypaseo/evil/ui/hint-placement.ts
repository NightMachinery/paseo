// YPaseo fork: see YPASEO.md. All geometry is in viewport pixels. Label order
// is fixed by the command, independently of the order in which we reserve space.
import type { HintPoint } from "../commands/hint-labels";

export interface HintBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface HintTarget {
  box: HintBox;
  textLeft: number | null;
  /** One of many boxes side by side that look alike, such as the words of a card. */
  boxed?: boolean;
}
interface Line {
  from: HintPoint;
  to: HintPoint;
}
export interface HintTagPlace {
  x: number;
  y: number;
  width: number;
  compact: boolean;
  target: HintBox;
  line: Line | null;
  fallback: "plain" | "text" | "icon" | null;
}

export const HINT_TAG_HEIGHT = 18;
const H = HINT_TAG_HEIGHT;
const reach = 3 * H;
const gap = 2;
export function hintTagWidth(label: string): number {
  return label.length * 7 + 10;
}

function intersects(a: HintBox, b: HintBox) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
function contains(a: HintBox, b: HintBox) {
  return a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;
}
function grow(b: HintBox, n: number) {
  return { left: b.left - n, right: b.right + n, top: b.top - n, bottom: b.bottom + n };
}
function clamp(x: number, min: number, max: number) {
  return Math.max(min, Math.min(x, max));
}
function center(b: HintBox) {
  return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
}
function nearest(b: HintBox, p: HintPoint) {
  return { x: clamp(p.x, b.left, b.right), y: clamp(p.y, b.top, b.bottom) };
}
function boxAt(x: number, y: number, width: number): HintBox {
  return { left: x, right: x + width, top: y, bottom: y + H };
}
function side({ from: a, to: b }: Line, p: HintPoint) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}
function extent({ from: a, to: b }: Line) {
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
}
export function linesMeet(a: Line, b: Line) {
  return (
    intersects(grow(extent(a), 0.01), extent(b)) &&
    side(a, b.from) * side(a, b.to) <= 0 &&
    side(b, a.from) * side(b, a.to) <= 0
  );
}
function hits(line: Line, b: HintBox) {
  // Separating axes of a rectangle and a segment: x, y and the segment normal.
  if (!intersects(extent(line), b)) return false;
  const dx = Math.abs(line.to.x - line.from.x);
  const dy = Math.abs(line.to.y - line.from.y);
  return 2 * Math.abs(side(line, center(b))) <= dy * (b.right - b.left) + dx * (b.bottom - b.top);
}

interface Item {
  index: number;
  box: HintBox;
  width: number;
  marked: boolean;
  textLeft: number | null;
  icon: boolean;
  boxed: boolean;
}
interface Reserved {
  box: HintBox;
  line: Line | null;
}

export function placeHintTags(input: {
  targets: readonly (HintTarget | null)[];
  labels: readonly string[];
  bounds: HintBox;
  text?: readonly HintBox[];
  icons?: readonly HintBox[];
  marked?: readonly boolean[];
  rtl?: boolean;
  isFree?: (box: HintBox) => boolean;
}): (HintTagPlace | null)[] {
  const { targets, labels, bounds, rtl = false, text = [], icons = [] } = input;
  const result: (HintTagPlace | null)[] = targets.map(() => null);
  const items: Item[] = targets.flatMap((t, index) => {
    if (!t || !intersects(t.box, bounds)) return [];
    const { box, textLeft, boxed = false } = t;
    return [
      {
        index,
        box,
        textLeft,
        width: hintTagWidth(labels[index]),
        boxed,
        marked: input.marked?.[index] ?? false,
        icon:
          !boxed && textLeft === null && box.right - box.left <= 44 && box.bottom - box.top <= 44,
      },
    ];
  });
  const reserved: Reserved[] = [];
  function reserve(item: Item, p: HintTagPlace) {
    result[item.index] = p;
    reserved.push({ box: grow(boxAt(p.x, p.y, p.width), gap), line: p.line });
  }
  function widthOf(item: Item, compact: boolean) {
    if (!item.marked) return item.width;
    return item.width + (compact ? -4 : 4);
  }

  // Cull once per target. Even a failed search in a crowded toolbar only
  // checks nearby obstacles, and never needs to query the page.
  function search(item: Item) {
    const { box: own, textLeft } = item;
    const vicinity = grow(own, reach + item.width + H);
    const words = text.filter((b) => intersects(vicinity, b));
    const glyphs = icons.filter((b) => intersects(vicinity, b));
    const controls = items
      .filter((o) => o !== item && intersects(vicinity, o.box) && !contains(o.box, own))
      .map((o) => o.box);
    const near = reserved.filter(
      (r) => intersects(vicinity, r.box) || (r.line && hits(r.line, vicinity)),
    );
    const lineObstacles = [
      ...controls,
      ...words.filter((b) => !intersects(b, own)),
      ...glyphs.filter((b) => !intersects(b, own)),
    ];
    function blocked(line: Line) {
      return (
        near.some((r) => hits(line, r.box) || (r.line && linesMeet(line, r.line))) ||
        lineObstacles.some((b) => hits(line, b))
      );
    }
    function cost(tag: HintBox, outside: boolean) {
      if (glyphs.some((b) => intersects(tag, b)) || (item.icon && !outside)) return 4;
      if (words.some((b) => intersects(tag, b)) || input.isFree?.(tag) === false) return 3;
      if (!outside && textLeft !== null && !words.length && tag.right >= textLeft) return 3;
      // Preserve button faces. A blank end of a long row is the last
      // resort for a whole toolbar trapped against the viewport edge.
      if (controls.some((b) => intersects(tag, b) && b.right - b.left <= 80)) return 4;
      if (controls.some((b) => intersects(tag, b))) return 2;
      if (contains(own, tag) && tag.left > own.left && tag.right < own.right) return 1;
      return 0;
    }
    let best: HintTagPlace | null = null;
    let score = Infinity;
    function attempt(x: number, y: number, compact: boolean, inBand = false): HintTagPlace | null {
      const width = widthOf(item, compact);
      const tag = boxAt(x, y, width);
      if (!contains(bounds, tag)) return null;
      if (near.some((r) => intersects(tag, r.box) || (r.line && hits(r.line, tag)))) return null;
      const outside = !intersects(own, tag);
      const rank = cost(tag, outside);
      if (rank >= score) return null;
      let line: Line | null = null;
      if (outside) {
        const to = nearest(own, center(tag));
        if (inBand) to.x = center(own).x;
        const from = nearest(tag, to);
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        if (length > reach) return null;
        if (length > 0) {
          line = { from, to };
          if (blocked(line)) return null;
        }
      }
      const fallback = ([null, "plain", "plain", "text", "icon"] as const)[rank];
      best = { x, y, width, compact, target: own, line, fallback };
      score = rank;
      return rank === 0 ? best : null;
    }
    return { attempt, best: () => best };
  }

  // Reserve a toolbar as a unit. Pack centres left to right, then shift the
  // strip back inside the viewport. Roll the whole strip back on a conflict.
  function pack(row: Item[], compact: boolean) {
    const xs: number[] = [];
    let cursor = bounds.left;
    for (const item of row) {
      const width = widthOf(item, compact);
      const x = Math.max(cursor, Math.round(center(item.box).x - width / 2));
      xs.push(x);
      cursor = x + width + gap;
    }
    let end = bounds.right;
    for (let i = row.length - 1; i >= 0; i--) {
      xs[i] = Math.min(xs[i], end - widthOf(row[i], compact));
      end = xs[i] - gap;
    }
    return xs;
  }
  function tryBand(row: Item[], xs: number[], y: number, compact: boolean, allowPlain: boolean) {
    if (xs[0] < bounds.left || y < bounds.top || y + H > bounds.bottom) return false;
    const start = reserved.length;
    for (const [i, item] of row.entries()) {
      const { attempt, best } = search(item);
      const spot = attempt(xs[i], y, compact, true) ?? best();
      if (!spot || (spot.fallback && !(allowPlain && spot.fallback === "plain"))) break;
      reserve(item, spot);
    }
    if (reserved.length - start === row.length) return true;
    reserved.length = start;
    for (const item of row) result[item.index] = null;
    return false;
  }
  function band(row: Item[]) {
    const top = Math.floor(Math.min(...row.map((i) => i.box.top)));
    const bottom = Math.ceil(Math.max(...row.map((i) => i.box.bottom)));
    const sizes = [false, true].map((compact) => ({ compact, xs: pack(row, compact) }));
    for (const distance of [5, 2, 8, 14, 20, 28, 36, 44, 52]) {
      for (const { xs, compact } of sizes) {
        if (
          tryBand(row, xs, top - H - distance, compact, false) ||
          tryBand(row, xs, bottom + distance, compact, false)
        )
          return;
      }
    }
    for (const { xs, compact } of sizes) {
      if (
        tryBand(row, xs, top - H - 4, compact, true) ||
        tryBand(row, xs, bottom + 4, compact, true) ||
        tryBand(row, xs, bottom + 1, compact, true) ||
        tryBand(row, xs, bottom, compact, true)
      )
        return;
    }
  }
  const buttons = items.filter((i) => i.icon).sort((a, b) => a.box.left - b.box.left);
  const grouped = new Set<Item>();
  for (const first of buttons) {
    if (grouped.has(first)) continue;
    const row = [first];
    for (const next of buttons) {
      const last = row[row.length - 1].box;
      if (next.box.left > last.right + 14) break;
      if (
        next.box.left < last.right ||
        grouped.has(next) ||
        Math.abs(center(first.box).y - center(next.box).y) > 3
      )
        continue;
      row.push(next);
      grouped.add(next);
    }
    if (row.length > 1) band(row);
  }

  type Search = ReturnType<typeof search>;
  function rowEdge(item: Item, near: Search, y: number, compact: boolean) {
    const { box: b, textLeft } = item;
    const { attempt } = near;
    const w = widthOf(item, compact);
    // When the leading margin is off-screen, use a common trailing
    // column even for indented rows whose icons leave a wider gutter.
    const flush = rtl ? b.right + w > bounds.right : b.left - w < bounds.left;
    const rightFirst = rtl !== flush && text.length > 0;
    const inside =
      attempt(rightFirst ? b.right - w : b.left, y, compact) ??
      attempt(rightFirst ? b.left : b.right - w, y, compact);
    if (inside) return inside;
    if (textLeft !== null && !rtl && textLeft - w - 2 >= b.left) {
      const gutter = attempt(textLeft - w - 2, y, compact);
      if (gutter) return gutter;
    }
    return null;
  }

  function edges(item: Item, near: Search, y: number, compact: boolean) {
    const b = item.box;
    const { attempt } = near;
    const w = widthOf(item, compact);
    if (!item.icon) {
      const beside = rtl ? b.right - 3 : b.left - w + 3;
      const attached =
        attempt(beside, y, compact) ?? attempt(rtl ? b.right - w / 2 : b.left - w / 2, y, compact);
      if (attached) return attached;
      const inside = rowEdge(item, near, y, compact);
      if (inside) return inside;
    }
    for (const d of [5, 2]) {
      const left = b.left - w - d,
        right = b.right + d;
      const spot =
        attempt(rtl ? right : left, y, compact) ?? attempt(rtl ? left : right, y, compact);
      if (spot) return spot;
    }
    return null;
  }

  function around(item: Item, near: Search, y: number, compact: boolean) {
    const { box: b } = item;
    const { attempt } = near;
    const w = widthOf(item, compact);
    const mid = clamp(Math.round(center(b).x - w / 2), bounds.left, bounds.right - w);
    for (let radius = 4; radius <= reach; radius += 5) {
      for (let offset = 0; offset <= radius * 2; offset += 4) {
        const shift = (offset % 8 === 0 ? 1 : -1) * Math.ceil(offset / 8) * 4;
        const x = mid + shift;
        const spot =
          attempt(x, b.top - H - radius, compact) ??
          attempt(x, b.bottom + radius, compact) ??
          attempt(b.left - w - radius, y + shift, compact) ??
          attempt(b.right + radius, y + shift, compact) ??
          attempt(mid + radius, b.top - H - Math.max(2, Math.abs(shift)), compact) ??
          attempt(mid - radius, b.bottom + Math.max(2, Math.abs(shift)), compact);
        if (spot) return spot;
      }
    }
    return null;
  }

  // Between two boxes a tag could belong to either, so it goes into its own: beside the last line,
  // which is dots until the meaning is open, else beside a line above it that is shorter, else into
  // the blank below, else over an edge.
  function nook(item: Item): HintTagPlace | null {
    const { box: b } = item;
    const compact = item.marked;
    const w = widthOf(item, compact);
    const vicinity = grow(b, H);
    // A line is higher than its letters.
    const words = text
      .filter((t) => intersects(vicinity, t))
      .map(({ left, right, top, bottom }) => ({ left, right, top: top + 3, bottom: bottom - 3 }));
    const taken = [...words, ...icons, ...reserved.map((r) => r.box)];
    const own = words.filter((t) => intersects(b, t)).sort((s, t) => t.bottom - s.bottom);
    const corner = b.right - w - 2;
    const spots = own.map((line): HintPoint => {
      const { y } = center(line);
      const row = own.filter((t) => Math.abs(center(t).y - y) < 4);
      return { x: Math.max(corner, ...row.map((t) => t.right + 2)), y: Math.round(y - H / 2) };
    });
    spots.push({ x: corner, y: b.bottom - H - 2 });
    for (const y of [b.top - H + 6, b.bottom - 6]) {
      for (let x = corner; x >= b.left; x -= 4) spots.push({ x, y });
    }
    const spot = spots.find(({ x, y }) => {
      const tag = boxAt(x, y, w);
      const isFree = !taken.some((t) => intersects(t, tag));
      return isFree && tag.right <= b.right + 4 && contains(bounds, tag);
    });
    return spot ? { ...spot, width: w, compact, target: b, line: null, fallback: null } : null;
  }
  function place(item: Item): HintTagPlace {
    const { box: b } = item;
    const inside = item.boxed && nook(item);
    if (inside) return inside;
    const near = search(item);
    const c = center(b);
    const y = clamp(
      Math.round(b.bottom - b.top > 2 * H ? b.top + 4 : c.y - H / 2),
      bounds.top,
      bounds.bottom - H,
    );
    const sizes = item.marked ? [false, true] : [false];
    for (const compact of sizes) {
      const edge = edges(item, near, y, compact);
      if (edge) return edge;
    }
    if (b.right - b.left > 80) {
      const row = insideRow(item, near, y);
      if (row) return row;
    }
    for (const compact of sizes) {
      const spot = around(item, near, y, compact);
      if (spot) return spot;
    }
    return insideRow(item, near, y) ?? fallbackSpot(item, near, y);
  }
  function insideRow(item: Item, { attempt, best }: Search, y: number) {
    const { box: b } = item;
    for (const compact of item.marked ? [false, true] : [false]) {
      const w = widthOf(item, compact);
      for (let offset = 0; offset <= b.right - b.left - w; offset += 3) {
        const x = rtl ? b.left + offset : b.right - w - offset;
        const spot = attempt(x, y, compact) ?? best();
        if (
          spot &&
          (!spot.fallback ||
            (spot.fallback === "plain" && contains(b, boxAt(spot.x, spot.y, spot.width))))
        )
          return spot;
      }
    }
    return null;
  }
  function fallbackSpot(item: Item, { attempt, best }: Search, y: number): HintTagPlace {
    const b = item.box;
    const c = center(b);
    const compact = item.marked;
    const w = widthOf(item, compact);
    const left = clamp(Math.round(c.x - w / 2), bounds.left, bounds.right - w);
    attempt(left, y, compact);
    const fallback = best();
    if (fallback) return fallback;

    // Saturated or coincident targets: never drop a key. Search the rest of
    // the scope for a free cell, without drawing a long or obstructed line.
    for (let top = bounds.top; top + H <= bounds.bottom; top += H + gap) {
      for (let x = bounds.left; x + w <= bounds.right; x += w + gap) {
        const tag = boxAt(x, top, w);
        if (reserved.every((r) => !intersects(tag, r.box) && (!r.line || !hits(r.line, tag)))) {
          return { x, y: top, width: w, compact, target: b, line: null, fallback: "icon" };
        }
      }
    }
    return { x: left, y, width: w, compact, target: b, line: null, fallback: "icon" };
  }
  const area = ({ box: b }: Item) => (b.right - b.left) * (b.bottom - b.top);
  const order = (a: Item, b: Item) => Number(b.boxed) - Number(a.boxed) || area(a) - area(b);
  for (const item of items.sort(order)) {
    if (!result[item.index]) reserve(item, place(item));
  }
  return result;
}
