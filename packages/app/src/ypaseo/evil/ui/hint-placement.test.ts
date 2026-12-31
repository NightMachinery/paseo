import { describe, expect, it } from "vitest";
import {
  HINT_TAG_HEIGHT,
  hintTagWidth,
  linesMeet,
  placeHintTags,
  type HintBox,
  type HintTarget,
} from "./hint-placement";

const VIEWPORT: HintBox = { left: 0, top: 0, right: 1440, bottom: 900 };

function target(left: number, top: number, width: number, height: number, text?: number) {
  const box = { left, top, right: left + width, bottom: top + height };
  return { box, textLeft: text ?? null } satisfies HintTarget;
}

describe("placeHintTags", () => {
  it("puts a tag beside a target with room on its leading side, centred on it", () => {
    const [place] = placeHintTags({
      targets: [target(326, 40, 110, 28, 352)],
      labels: ["g"],
      bounds: VIEWPORT,
    });
    const width = hintTagWidth("g");
    expect(place).not.toBeNull();
    expect(place!.x + width).toBeLessThanOrEqual(326 + 3);
    expect(place!.x + width).toBeGreaterThan(326);
    expect(place!.y).toBe(40 + (28 - HINT_TAG_HEIGHT) / 2);
  });

  it("never covers a target's label when the target starts at the edge of the screen", () => {
    // A sidebar row: it starts at x 8, its icon at 16 and its label at 38.
    const [place] = placeHintTags({
      targets: [target(8, 180, 300, 30, 38)],
      labels: ["as"],
      bounds: VIEWPORT,
    });
    expect(place).not.toBeNull();
    expect(place!.x).toBeGreaterThanOrEqual(0);
    expect(place!.x + hintTagWidth("as")).toBeLessThanOrEqual(38);
  });

  it("keeps a tag beside its target off a neighbouring target", () => {
    // Two buttons side by side; the right one has no room beside it without covering the left.
    const [, right] = placeHintTags({
      targets: [target(400, 700, 60, 24, 420), target(462, 700, 60, 24, 482)],
      labels: ["a", "s"],
      bounds: VIEWPORT,
    });
    expect(right).not.toBeNull();
    expect(right!.x).toBeGreaterThanOrEqual(460);
    expect(right!.x + hintTagWidth("s")).toBeLessThanOrEqual(482);
  });

  it("does not stack two tags on each other", () => {
    const places = placeHintTags({
      targets: [target(200, 100, 40, 24), target(200, 110, 40, 24)],
      labels: ["a", "s"],
      bounds: VIEWPORT,
    });
    const [first, second] = places;
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    const overlap =
      Math.abs(first!.x - second!.x) < hintTagWidth("a") &&
      Math.abs(first!.y - second!.y) < HINT_TAG_HEIGHT;
    expect(overlap).toBe(false);
  });

  it("stays inside the bounds of an open menu", () => {
    const menu: HintBox = { left: 300, top: 200, right: 500, bottom: 400 };
    const [place] = placeHintTags({
      targets: [target(304, 210, 190, 28, 330)],
      labels: ["a"],
      bounds: menu,
    });
    expect(place!.x).toBeGreaterThanOrEqual(300);
    expect(place!.x + hintTagWidth("a")).toBeLessThanOrEqual(330);
  });

  it("anchors a tall target's tag on its first line", () => {
    const [place] = placeHintTags({
      targets: [target(406, 650, 780, 60, 418)],
      labels: ["e"],
      bounds: VIEWPORT,
    });
    expect(place!.y).toBe(654);
  });

  it("does not put a tag beside its target over a neighbour's words", () => {
    // An icon button right after a title: the space on its left shows text.
    const [place] = placeHintTags({
      targets: [target(607, 8, 20, 20)],
      labels: ["d"],
      bounds: VIEWPORT,
      isFree: (box) => box.right <= 560 || box.left >= 607,
    });
    expect(place!.x).toBeGreaterThanOrEqual(607);
  });

  it("ends a tag beside its target before text that starts at the target's edge", () => {
    const [place] = placeHintTags({
      targets: [target(487, 715, 780, 20, 487)],
      labels: ["as"],
      bounds: VIEWPORT,
    });
    expect(place!.x + hintTagWidth("as")).toBeLessThan(487);
  });

  it("drops targets outside the bounds", () => {
    expect(
      placeHintTags({
        targets: [target(10, 950, 40, 20), null],
        labels: ["a", "s"],
        bounds: VIEWPORT,
      }),
    ).toEqual([null, null]);
  });

  /** Fails when two placed tags overlap or one leaves the bounds. */
  function expectApart(
    places: ReturnType<typeof placeHintTags>,
    labels: string[],
    bounds: HintBox,
  ) {
    const boxes = places.flatMap((place, index) =>
      place
        ? [
            {
              left: place.x,
              top: place.y,
              right: place.x + hintTagWidth(labels[index]),
              bottom: place.y + HINT_TAG_HEIGHT,
            },
          ]
        : [],
    );
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(bounds.left);
      expect(box.right).toBeLessThanOrEqual(bounds.right);
      expect(box.top).toBeGreaterThanOrEqual(bounds.top);
      expect(box.bottom).toBeLessThanOrEqual(bounds.bottom);
    }
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const overlap =
          a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(overlap, `${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`).toBe(false);
      }
    }
  }

  it("never stacks the tags of three targets 20 px apart (a message's toolbar)", () => {
    // Copy, fork and a third icon under a reply, 16 px wide, 20 px apart, with text after them.
    const targets = [target(500, 436, 16, 16), target(520, 436, 16, 16), target(540, 436, 16, 16)];
    const labels = ["C", "AA", "AI"];
    const places = placeHintTags({ targets, labels, bounds: VIEWPORT });
    expect(places.every((place) => place !== null)).toBe(true);
    expectApart(places, labels, VIEWPORT);
  });

  it("keeps them apart when no place beside them is free, in any order", () => {
    const targets = [target(540, 436, 16, 16), target(500, 436, 16, 16), target(520, 436, 16, 16)];
    const labels = ["C", "AA", "AI"];
    const places = placeHintTags({ targets, labels, bounds: VIEWPORT, isFree: () => false });
    expect(places.every((place) => place !== null)).toBe(true);
    expectApart(places, labels, VIEWPORT);
  });

  it("keeps a crowded row apart and on screen at the right edge", () => {
    const targets = Array.from({ length: 8 }, (_, i) => target(1340 + i * 12, 2, 10, 10));
    const labels = ["AS", "AD", "AF", "AG", "AH", "AJ", "AK", "AL"];
    const places = placeHintTags({ targets, labels, bounds: VIEWPORT });
    expect(places.every((place) => place !== null)).toBe(true);
    expectApart(places, labels, VIEWPORT);
  });
});

describe("hint connectors", () => {
  it("keeps a shuffled toolbar in visual order with short arrows at the button edge", () => {
    const targets = [160, 100, 130, 190].map((x) => target(x, 100, 24, 24));
    const places = placeHintTags({ targets, labels: ["aa", "s", "d", "ff"], bounds: VIEWPORT });
    const sorted = [1, 2, 0, 3].map((i) => places[i]!);
    expect(new Set(sorted.map((p) => p.y)).size).toBe(1);
    for (const [i, p] of sorted.entries()) {
      if (i) expect(p.x).toBeGreaterThanOrEqual(sorted[i - 1].x + sorted[i - 1].width);
      expect(p.line?.to).toEqual({ x: 112 + i * 30, y: 100 });
      expect(p.line!.from.y).toBe(p.y + HINT_TAG_HEIGHT);
      expect(p.line!.to.y - p.line!.from.y).toBeLessThanOrEqual(3 * HINT_TAG_HEIGHT);
      if (i) expect(p.line!.from.x).toBeGreaterThan(sorted[i - 1].line!.from.x);
    }
  });

  it("avoids a band of words and icons and uses compact tags when necessary", () => {
    const targets = [0, 24, 48].map((x) => target(x, 36, 22, 22));
    const places = placeHintTags({
      targets,
      labels: ["aa", "bb", "cc"],
      bounds: { left: 0, top: 0, right: 72, bottom: 100 },
      text: [{ left: 0, top: 0, right: 72, bottom: 34 }],
      icons: [{ left: 0, top: 80, right: 72, bottom: 100 }],
      marked: [true, true, true],
    });
    for (const [i, p] of places.entries()) {
      expect(p!.compact).toBe(true);
      expect(p!.y).toBeGreaterThanOrEqual(58);
      expect(p!.y + HINT_TAG_HEIGHT).toBeLessThanOrEqual(80);
      expect(p!.line!.to.y).toBe(58);
      expect(p!.fallback).toBeNull();
      if (i) expect(p!.x).toBeGreaterThanOrEqual(places[i - 1]!.x + places[i - 1]!.width);
    }
  });

  it("mirrors the leading margin and protects status dots", () => {
    const [p] = placeHintTags({
      targets: [target(160, 20, 200, 26)],
      labels: ["as"],
      bounds: VIEWPORT,
      rtl: true,
      icons: [{ left: 341, top: 24, right: 353, bottom: 41 }],
    });
    expect(p!.x).toBeGreaterThanOrEqual(353);
    expect(p!.x).toBeLessThanOrEqual(360);
  });

  it("keeps a toolbar against the top edge clear of the branch name below it", () => {
    const targets = [76, 105, 134, 163].map((x) => target(x, 10.5, 27, 26));
    const places = placeHintTags({
      targets: [...targets, target(0, 48, 200, 30, 27)],
      bounds: { left: 0, top: 0, right: 200, bottom: 120 },
      labels: ["dd", "dc", "fd", "fj", "ds"],
      marked: [false, false, true, true, true],
      text: [{ left: 27, top: 55, right: 152, bottom: 71 }],
      icons: [{ left: 5, top: 56, right: 20, bottom: 71 }],
    });
    const buttons = places.slice(0, 4);
    expect(new Set(buttons.map((p) => p!.y)).size).toBe(1);
    for (const [i, p] of buttons.entries()) {
      expect(p!.y).toBeGreaterThanOrEqual(36.5);
      expect(p!.y + HINT_TAG_HEIGHT).toBeLessThanOrEqual(55);
      expect(p!.line?.to.y).toBe(36.5);
      expect(p!.fallback).toBe("plain");
      if (i) expect(p!.x).toBeGreaterThanOrEqual(buttons[i - 1]!.x + buttons[i - 1]!.width);
    }
  });

  it("retains targets in a full menu and reports when text or icons must be covered", () => {
    const bounds = { left: 0, top: 0, right: 28, bottom: 40 };
    const targets = [target(0, 0, 28, 20, 0), target(0, 20, 28, 20)];
    const places = placeHintTags({
      targets,
      bounds,
      labels: ["a", "b"],
      text: [targets[0].box],
      icons: [targets[1].box],
    });
    expect(places.map((p) => p?.fallback)).toEqual(["text", "icon"]);
    expect(places[1]!.y - places[0]!.y).toBeGreaterThanOrEqual(HINT_TAG_HEIGHT);
  });
});

describe("the boxes of a word card", () => {
  const line = (left: number, top: number, width: number): HintBox => ({
    left,
    top,
    right: left + width,
    bottom: top + 16,
  });
  /** A box of 44 by 57 with its word, its pronunciation and its meaning. */
  const word = (left: number, top: number, widths: [number, number, number], height = 57) => ({
    target: { ...target(left, top, 44, height, left + 9), boxed: true },
    text: widths.map((width, row) => line(left + 9, top + 5 + row * 15, width)),
  });
  function place(words: ReturnType<typeof word>[], label = "a", more: HintBox[] = []) {
    const places = placeHintTags({
      targets: words.map((one) => one.target),
      labels: words.map((_, index) => label + "sdfghjkl"[index]),
      bounds: VIEWPORT,
      text: [...words.flatMap((one) => one.text), ...more],
      marked: words.map(() => true),
    });
    return places.map((spot) => spot!);
  }
  const middle = (spot: { y: number }) => spot.y + HINT_TAG_HEIGHT / 2;

  it("puts the tag of each into the box, beside the dots", () => {
    const words = [0, 1, 2].map((index) => word(100 + 52 * index, 200, [20, 26, 9]));
    for (const [index, spot] of place(words).entries()) {
      const { box } = words[index].target;
      expect(spot.x).toBeGreaterThanOrEqual(box.left + 18);
      expect(spot.x + spot.width).toBeLessThanOrEqual(box.right);
      expect(Math.abs(middle(spot) - (200 + 5 + 30 + 8))).toBeLessThanOrEqual(1);
      expect(spot).toMatchObject({ compact: true, line: null, fallback: null });
    }
  });

  it("goes beside a shorter line when the meaning is open and fills the last one", () => {
    const [spot] = place([word(100, 200, [26, 8, 26])]);
    expect(middle(spot)).toBe(200 + 5 + 15 + 8);
  });

  it("goes below the text in a box that is as high as its neighbours", () => {
    const [spot] = place([word(100, 200, [26, 26, 26], 97)]);
    expect(spot.y).toBeGreaterThanOrEqual(200 + 5 + 30 + 16 - 3);
    expect(spot.y + HINT_TAG_HEIGHT).toBeLessThanOrEqual(200 + 97);
  });

  it("hangs over an edge where every line is full, and never over another tag or a letter", () => {
    const rows = Array.from({ length: 6 }, (_, index) =>
      word(100 + 52 * (index % 3), 200 + 65 * Math.floor(index / 3), [26, 26, 26]),
    );
    const badge = line(134, 193, 18); // a marked word's question mark
    const spots = place(rows, "a", [badge]);
    for (const [index, spot] of spots.entries()) {
      const { box } = rows[index].target;
      const edges = [box.top, box.bottom].map((edge) => Math.abs(middle(spot) - edge));
      expect(Math.min(...edges)).toBeLessThan(HINT_TAG_HEIGHT / 2);
      expect(spot.x).toBeGreaterThanOrEqual(box.left);
      expect(spot.x + spot.width).toBeLessThanOrEqual(box.right);
      for (const other of spots.slice(index + 1)) {
        expect(
          spot.x + spot.width <= other.x ||
            other.x + other.width <= spot.x ||
            Math.abs(spot.y - other.y) >= HINT_TAG_HEIGHT,
        ).toBe(true);
      }
    }
    expect(spots[0].x + spots[0].width).toBeLessThanOrEqual(badge.left);
  });

  it("leaves the boxes to their own tags", () => {
    const words = [0, 1].map((index) => word(100 + 52 * index, 200, [20, 26, 9]));
    const [button] = placeHintTags({
      targets: [target(100, 164, 32, 28), ...words.map((one) => one.target)],
      labels: ["as", "ad", "af"],
      bounds: VIEWPORT,
      text: words.flatMap((one) => one.text),
    });
    expect(button!.y + HINT_TAG_HEIGHT <= 200 || button!.x + button!.width <= 100).toBe(true);
  });
});

describe("line collisions", () => {
  it("rejects crossing, touching and overlapping connectors but accepts separate parallel lines", () => {
    const a = { from: { x: 1, y: 0 }, to: { x: 9, y: 8 } };
    expect(linesMeet(a, { from: { x: 9, y: 0 }, to: { x: 1, y: 8 } })).toBe(true);
    expect(linesMeet(a, { from: { x: 9, y: 8 }, to: { x: 9, y: 10 } })).toBe(true);
    expect(linesMeet(a, { from: { x: 3, y: 2 }, to: { x: 6, y: 5 } })).toBe(true);
    expect(linesMeet(a, { from: { x: 2, y: 0 }, to: { x: 10, y: 8 } })).toBe(false);
  });

  it("keeps every corner target reachable and every leader separate", () => {
    const targets = [
      target(0, 0, 20, 20),
      target(110, 0, 20, 20),
      target(0, 74, 20, 20),
      target(110, 74, 20, 20),
      target(26, 35, 18, 18),
      target(48, 35, 18, 18),
      target(70, 35, 18, 18),
    ];
    const places = placeHintTags({
      targets,
      labels: ["aa", "bb", "cc", "dd", "ee", "ff", "gg"],
      bounds: { left: 0, top: 0, right: 130, bottom: 94 },
      marked: targets.map(() => true),
    });
    for (const [i, p] of places.entries()) {
      expect(p).not.toBeNull();
      expect(p!.x).toBeGreaterThanOrEqual(0);
      expect(p!.x + p!.width).toBeLessThanOrEqual(130);
      for (const q of places.slice(i + 1)) {
        expect(
          p!.x + p!.width <= q!.x ||
            q!.x + q!.width <= p!.x ||
            Math.abs(p!.y - q!.y) >= HINT_TAG_HEIGHT,
        ).toBe(true);
        if (p?.line && q?.line) expect(linesMeet(p.line, q.line)).toBe(false);
      }
    }
  });
});
