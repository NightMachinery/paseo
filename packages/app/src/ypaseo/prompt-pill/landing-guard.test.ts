import { describe, expect, it } from "vitest";
import {
  createLandingGuard,
  LANDING_GUARD_DATA_SETTLE_MS,
  LANDING_GUARD_MS,
} from "./landing-guard";

function createHarness(options: { errors: (number | undefined)[]; atEnd?: boolean }) {
  let rowCount = 10;
  const frames = new Map<number, () => void>();
  let nextFrameId = 1;
  let time = 0;
  const errors = [...options.errors];
  const scrolls: number[] = [];
  let pendingScroll: (() => void) | null = null;
  const guard = createLandingGuard({
    requestFrame: (callback) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelFrame: (id) => frames.delete(id),
    now: () => time,
    landingError: () => (errors.length > 1 ? errors.shift() : errors[0]),
    isAtEnd: () => options.atEnd ?? false,
    dataVersion: () => rowCount,
    scrollBy: (delta) => {
      scrolls.push(delta);
      return new Promise<void>((resolve) => {
        pendingScroll = resolve;
      });
    },
  });
  const frame = (ms = 16) => {
    time += ms;
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback();
  };
  const finishScroll = async () => {
    pendingScroll?.();
    pendingScroll = null;
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    guard,
    scrolls,
    frame,
    finishScroll,
    pendingFrames: () => frames.size,
    addRows: () => {
      rowCount += 5;
    },
  };
}

describe("createLandingGuard", () => {
  it("leaves a landing within 2 px alone", () => {
    const h = createHarness({ errors: [0, 2, -2, 1] });
    h.guard.start("row");
    for (let i = 0; i < 4; i += 1) h.frame();
    expect(h.scrolls).toEqual([]);
    expect(h.guard.rowId()).toBe("row");
  });

  it("corrects a row pushed off its line once the error holds, one correction at a time", async () => {
    // A code block above measured late and pushed the target 2118 px down.
    const h = createHarness({ errors: [0, 2118, 2118, 2118, 0] });
    h.guard.start("row"); // 0
    h.frame(); // 2118: first frame of it
    expect(h.scrolls).toEqual([]);
    h.frame(); // 2118 again: held, corrected
    expect(h.scrolls).toEqual([2118]);
    h.frame(); // the correction is still in flight: no second scroll
    expect(h.scrolls).toEqual([2118]);
    await h.finishScroll();
    h.frame(); // 2118
    h.frame(); // 0: not held, nothing to correct
    h.frame();
    expect(h.scrolls).toEqual([2118]);
  });

  it("does not chase a one-frame spike", () => {
    const h = createHarness({ errors: [0, 900, 0, 0, 0] });
    h.guard.start("row");
    for (let i = 0; i < 4; i += 1) h.frame();
    expect(h.scrolls).toEqual([]);
  });

  it("waits out the positions running ahead after rows are added above", () => {
    // Older history loads above: for a few frames the error reads a whole screen, then clears.
    const h = createHarness({ errors: [0, 0, 14940, 14940, 14940, 14940, 0] });
    h.guard.start("row");
    h.frame();
    h.addRows();
    for (let i = 0; i < 4; i += 1) h.frame();
    expect(h.scrolls).toEqual([]);
    h.frame(LANDING_GUARD_DATA_SETTLE_MS);
    h.frame();
    expect(h.scrolls).toEqual([]);
  });

  it("corrects an error that is still there once rows have settled", () => {
    const h = createHarness({ errors: [0, 600] });
    h.guard.start("row");
    h.addRows();
    h.frame();
    h.frame();
    expect(h.scrolls).toEqual([]);
    h.frame(LANDING_GUARD_DATA_SETTLE_MS);
    expect(h.scrolls).toEqual([600]);
  });

  it("does not chase a target the end clamps below its line", () => {
    const h = createHarness({ errors: [300], atEnd: true });
    h.guard.start("row");
    for (let i = 0; i < 3; i += 1) h.frame();
    expect(h.scrolls).toEqual([]);
  });

  it("still corrects a target above its line at the end", () => {
    const h = createHarness({ errors: [-40], atEnd: true });
    h.guard.start("row");
    h.frame();
    expect(h.scrolls).toEqual([-40]);
  });

  it("ignores frames where the target has no position", () => {
    const h = createHarness({ errors: [undefined] });
    h.guard.start("row");
    h.frame();
    h.frame();
    expect(h.scrolls).toEqual([]);
  });

  it("ends by itself after the guard window, later if rows changed late", () => {
    const h = createHarness({ errors: [0] });
    h.guard.start("row");
    h.frame(LANDING_GUARD_MS - 1);
    expect(h.guard.rowId()).toBe("row");
    h.frame(1);
    expect(h.guard.rowId()).toBeNull();
    expect(h.pendingFrames()).toBe(0);
    expect(LANDING_GUARD_MS).toBe(1500);

    const late = createHarness({ errors: [0] });
    late.guard.start("row");
    late.frame(LANDING_GUARD_MS - 100);
    late.addRows();
    late.frame();
    late.frame(200);
    expect(late.guard.rowId()).toBe("row");
    late.frame(LANDING_GUARD_DATA_SETTLE_MS);
    expect(late.guard.rowId()).toBeNull();
  });

  it("cancel ends it at once, and a correction finishing late changes nothing", async () => {
    const h = createHarness({ errors: [50] });
    h.guard.start("row");
    h.frame();
    expect(h.scrolls).toEqual([50]);
    h.guard.cancel();
    expect(h.guard.rowId()).toBeNull();
    expect(h.pendingFrames()).toBe(0);
    await h.finishScroll();
    h.frame();
    expect(h.scrolls).toEqual([50]);
  });

  it("a newer start guards the new row from scratch", () => {
    const h = createHarness({ errors: [50] });
    h.guard.start("a");
    h.frame();
    expect(h.scrolls).toEqual([50]);
    h.guard.start("b");
    expect(h.guard.rowId()).toBe("b");
    expect(h.scrolls).toEqual([50]);
    h.frame();
    expect(h.scrolls).toEqual([50, 50]);
  });
});
