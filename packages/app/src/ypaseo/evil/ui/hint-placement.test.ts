import { describe, expect, it } from "vitest";
import {
  HINT_TAG_HEIGHT,
  hintTagWidth,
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
