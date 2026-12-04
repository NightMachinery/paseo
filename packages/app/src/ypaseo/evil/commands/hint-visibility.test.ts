import { describe, expect, it } from "vitest";
import {
  firstHintHit,
  hintSamplePoints,
  hintVisiblePart,
  type HintLayer,
  type HintRect,
} from "./hint-visibility";

const VIEWPORT: HintRect = { left: 0, top: 0, right: 1440, bottom: 900 };

function layer(rect: HintRect, patch: Partial<HintLayer> = {}): HintLayer {
  return { rect, opacity: "1", visibility: "visible", clips: false, ...patch };
}

const BUTTON = { left: 100, top: 100, right: 140, bottom: 124 };

describe("hintVisiblePart", () => {
  it("keeps a plain target whole", () => {
    const part = hintVisiblePart({ target: layer(BUTTON), ancestors: [], viewport: VIEWPORT });
    expect(part).toEqual({ ok: true, box: BUTTON, centre: { x: 120, y: 112 } });
  });

  it("drops a collapsed row (no height)", () => {
    const row = { left: 100, top: 300, right: 400, bottom: 300 };
    expect(hintVisiblePart({ target: layer(row), ancestors: [], viewport: VIEWPORT })).toEqual({
      ok: false,
      miss: "zero-size",
    });
  });

  it("drops a target clipped away by an overflow:hidden ancestor", () => {
    // A collapsed disclosure: the content keeps its size, the box around it is 0 px tall.
    const disclosure = layer({ left: 80, top: 90, right: 500, bottom: 90 }, { clips: true });
    expect(
      hintVisiblePart({ target: layer(BUTTON), ancestors: [disclosure], viewport: VIEWPORT }),
    ).toEqual({ ok: false, miss: "clipped" });
  });

  it("drops a row scrolled out of its scroller, though it is inside the viewport", () => {
    const scroller = layer({ left: 0, top: 200, right: 600, bottom: 600 }, { clips: true });
    expect(
      hintVisiblePart({ target: layer(BUTTON), ancestors: [scroller], viewport: VIEWPORT }),
    ).toEqual({ ok: false, miss: "clipped" });
  });

  it("cuts a half scrolled-out target to its visible part", () => {
    const scroller = layer({ left: 0, top: 112, right: 600, bottom: 600 }, { clips: true });
    const part = hintVisiblePart({
      target: layer(BUTTON),
      ancestors: [scroller],
      viewport: VIEWPORT,
    });
    expect(part).toEqual({
      ok: true,
      box: { left: 100, top: 112, right: 140, bottom: 124 },
      centre: { x: 120, y: 118 },
    });
  });

  it("ignores ancestors that do not clip", () => {
    const wrapper = layer({ left: 0, top: 0, right: 10, bottom: 10 });
    expect(
      hintVisiblePart({ target: layer(BUTTON), ancestors: [wrapper], viewport: VIEWPORT }).ok,
    ).toBe(true);
  });

  it("drops a target outside the viewport", () => {
    const below = { left: 100, top: 950, right: 140, bottom: 974 };
    expect(hintVisiblePart({ target: layer(below), ancestors: [], viewport: VIEWPORT })).toEqual({
      ok: false,
      miss: "outside-viewport",
    });
  });

  it("drops a target inside a zero-opacity ancestor (a hover-only toolbar)", () => {
    const trailingRow = layer({ left: 90, top: 96, right: 200, bottom: 130 }, { opacity: "0" });
    expect(
      hintVisiblePart({ target: layer(BUTTON), ancestors: [trailingRow], viewport: VIEWPORT }),
    ).toEqual({ ok: false, miss: "transparent" });
  });

  it("drops a zero-opacity target", () => {
    expect(
      hintVisiblePart({
        target: layer(BUTTON, { opacity: "0" }),
        ancestors: [],
        viewport: VIEWPORT,
      }),
    ).toEqual({ ok: false, miss: "transparent" });
  });

  it("drops a visibility:hidden target", () => {
    expect(
      hintVisiblePart({
        target: layer(BUTTON, { visibility: "hidden" }),
        ancestors: [],
        viewport: VIEWPORT,
      }),
    ).toEqual({ ok: false, miss: "hidden" });
  });
});

describe("firstHintHit", () => {
  it("tries the centre first", () => {
    expect(hintSamplePoints(BUTTON)[0]).toEqual({ x: 120, y: 112 });
    expect(firstHintHit(BUTTON, () => true)).toEqual({ x: 120, y: 112 });
  });

  it("finds the target when a badge covers its centre", () => {
    const hit = firstHintHit(BUTTON, (point) => !(point.x === 120 && point.y === 112));
    expect(hit).toEqual({ x: 110, y: 106 });
  });

  it(
    "refuses a target whose every point hits something else: covered, or under a " +
      "pointer-events:none layer, where the hit lands on an ancestor",
    () => {
      expect(firstHintHit(BUTTON, () => false)).toBeNull();
    },
  );
});
