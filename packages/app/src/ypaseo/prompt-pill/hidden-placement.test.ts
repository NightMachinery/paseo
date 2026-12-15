import { describe, expect, it } from "vitest";
import {
  createHiddenPlacement,
  HIDDEN_PLACEMENT_TIMEOUT_MS,
  isNearPromptJump,
  QUIET_LAYOUT_MAX_FRAMES,
  waitForQuietLayout,
  type HiddenPlacementEnd,
} from "./hidden-placement";

describe("isNearPromptJump", () => {
  const measured = (sizes: (number | undefined)[]) => (index: number) => sizes[index];

  it("lands directly when the rows between and a viewport below the target are measured", () => {
    const sizeAt = measured([100, 100, 100, 100, 100, 100]);
    expect(
      isNearPromptJump({ rowCount: 6, fromIndex: 4, targetIndex: 1, viewportHeight: 250, sizeAt }),
    ).toBe(true);
  });

  it("hides when a row between the top row and the target is an estimate", () => {
    const sizeAt = measured([100, 100, undefined, 100, 100]);
    expect(
      isNearPromptJump({ rowCount: 5, fromIndex: 4, targetIndex: 0, viewportHeight: 100, sizeAt }),
    ).toBe(false);
  });

  it("hides when the screen below the target is not measured yet", () => {
    const sizeAt = measured([100, 100, undefined, 100]);
    expect(
      isNearPromptJump({ rowCount: 4, fromIndex: 1, targetIndex: 1, viewportHeight: 250, sizeAt }),
    ).toBe(false);
  });

  it("accepts a target near the end whose rows below are all measured", () => {
    const sizeAt = measured([undefined, 100, 100]);
    expect(
      isNearPromptJump({ rowCount: 3, fromIndex: 1, targetIndex: 2, viewportHeight: 900, sizeAt }),
    ).toBe(true);
  });

  it("hides without a known top row or with a target outside the rows", () => {
    const sizeAt = measured([100, 100]);
    const base = { rowCount: 2, viewportHeight: 10, sizeAt };
    expect(isNearPromptJump({ ...base, fromIndex: undefined, targetIndex: 0 })).toBe(false);
    expect(isNearPromptJump({ ...base, fromIndex: 0, targetIndex: 2 })).toBe(false);
  });
});

function createHarness(options: { errors: (number | undefined)[]; atEnd?: boolean }) {
  const frames = new Map<number, () => void>();
  let nextFrameId = 1;
  let timer: (() => void) | null = null;
  let pendingAim: (() => void) | null = null;
  const errors = [...options.errors];
  const log = {
    hidden: [] as boolean[],
    aims: 0,
    ends: [] as HiddenPlacementEnd[],
  };
  const placement = createHiddenPlacement({
    requestFrame: (callback) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelFrame: (id) => frames.delete(id),
    setTimer: (callback) => {
      timer = callback;
      return callback;
    },
    clearTimer: () => {
      timer = null;
    },
    setHidden: (hidden) => log.hidden.push(hidden),
    aim: () => {
      log.aims += 1;
      return new Promise<void>((resolve) => {
        pendingAim = resolve;
      });
    },
    landingError: () => (errors.length > 1 ? errors.shift() : errors[0]),
    isAtEnd: () => options.atEnd ?? false,
    onEnd: (reason) => log.ends.push(reason),
  });
  const frame = () => {
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, callback] of pending) callback();
  };
  const finishAim = async () => {
    pendingAim?.();
    pendingAim = null;
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    placement,
    log,
    frame,
    finishAim,
    fireTimeout: () => timer?.(),
    hasTimer: () => timer !== null,
  };
}

describe("createHiddenPlacement", () => {
  it("hides, waits a frame for the hide to commit, then aims", () => {
    const h = createHarness({ errors: [0] });
    h.placement.start();
    expect(h.log.hidden).toEqual([true]);
    expect(h.log.aims).toBe(0);
    h.frame();
    expect(h.log.aims).toBe(1);
  });

  it("shows the list after 2 consecutive frames within tolerance", async () => {
    const h = createHarness({ errors: [1] });
    h.placement.start();
    h.frame();
    await h.finishAim();
    h.frame();
    expect(h.placement.isActive()).toBe(true);
    h.frame();
    expect(h.placement.isActive()).toBe(false);
    expect(h.log.hidden).toEqual([true, false]);
    expect(h.log.ends).toEqual(["settled"]);
    expect(h.hasTimer()).toBe(false);
  });

  it("re-aims while the landing is off, and only after the previous aim finished", async () => {
    const h = createHarness({ errors: [120, 40, 0] });
    h.placement.start();
    h.frame();
    h.frame(); // the aim is still running: no sample, no second aim
    expect(h.log.aims).toBe(1);
    await h.finishAim();
    h.frame(); // 120 px off
    expect(h.log.aims).toBe(2);
    await h.finishAim();
    h.frame(); // 40 px off
    expect(h.log.aims).toBe(3);
    await h.finishAim();
    h.frame();
    h.frame();
    expect(h.log.ends).toEqual(["settled"]);
  });

  it("a single good frame between bad ones does not count as settled", async () => {
    const h = createHarness({ errors: [undefined, 0, undefined, 0, 0] });
    h.placement.start();
    h.frame();
    await h.finishAim();
    h.frame(); // undefined
    h.frame(); // 0: one stable frame
    h.frame(); // undefined: reset
    h.frame(); // 0
    expect(h.placement.isActive()).toBe(true);
    h.frame(); // 0: second in a row
    expect(h.placement.isActive()).toBe(false);
    expect(h.log.aims).toBe(1);
  });

  it("places a target clamped by the end once it stops moving, without re-aiming", async () => {
    const h = createHarness({ errors: [300, 300, 300], atEnd: true });
    h.placement.start();
    h.frame();
    await h.finishAim();
    h.frame();
    h.frame();
    h.frame();
    expect(h.log.ends).toEqual(["settled"]);
    expect(h.log.aims).toBe(1);
  });

  it("shows the list at the timeout whatever the landing", async () => {
    const h = createHarness({ errors: [undefined] });
    h.placement.start();
    h.frame();
    await h.finishAim();
    h.frame();
    h.fireTimeout();
    expect(h.log.hidden).toEqual([true, false]);
    expect(h.log.ends).toEqual(["timeout"]);
    h.frame();
    expect(h.log.aims).toBe(1);
    expect(HIDDEN_PLACEMENT_TIMEOUT_MS).toBe(800);
  });

  it("cancel shows the list at once and stops sampling", async () => {
    const h = createHarness({ errors: [50] });
    h.placement.start();
    h.frame();
    h.placement.cancel();
    expect(h.log.hidden).toEqual([true, false]);
    expect(h.log.ends).toEqual(["cancelled"]);
    await h.finishAim();
    h.frame();
    expect(h.log.aims).toBe(1);
    h.placement.cancel();
    expect(h.log.ends).toEqual(["cancelled"]);
  });

  it("a newer start ends the previous placement and begins again", async () => {
    const h = createHarness({ errors: [0] });
    h.placement.start();
    h.frame();
    h.placement.start();
    expect(h.log.hidden).toEqual([true, false, true]);
    expect(h.log.ends).toEqual(["cancelled"]);
    // The first aim's completion must not unblock the second placement's sampling early.
    await h.finishAim();
    h.frame();
    expect(h.log.aims).toBe(2);
  });
});

describe("waitForQuietLayout", () => {
  function run(signatures: (string | undefined)[]) {
    const frames: (() => void)[] = [];
    let quietAt: number | null = null;
    let frame = 0;
    const sigs = [...signatures];
    const cancel = waitForQuietLayout({
      requestFrame: (callback) => frames.push(callback),
      cancelFrame: () => {
        frames.length = 0;
      },
      signature: () => (sigs.length > 1 ? sigs.shift() : sigs[0]),
      onQuiet: () => {
        quietAt = frame;
      },
    });
    const step = () => {
      frame += 1;
      const pending = frames.splice(0);
      for (const callback of pending) callback();
    };
    return { step, cancel, quietAt: () => quietAt };
  }

  it("aims once the geometry holds for 2 frames", () => {
    const w = run(["a", "a", "a"]);
    w.step();
    expect(w.quietAt()).toBeNull();
    w.step();
    expect(w.quietAt()).toBe(2);
  });

  it("waits out a prepend that moves the offset over several frames", () => {
    const w = run(["s0", "s1", "s2", "s2", "s2"]);
    for (let i = 0; i < 3; i += 1) w.step();
    expect(w.quietAt()).toBeNull();
    w.step();
    expect(w.quietAt()).toBe(4);
  });

  it("does not count frames where the target has no position", () => {
    const w = run([undefined, undefined, undefined, "p", "p", "p"]);
    for (let i = 0; i < 4; i += 1) w.step();
    expect(w.quietAt()).toBeNull();
    w.step();
    expect(w.quietAt()).toBe(5);
  });

  it("gives up waiting after the frame cap", () => {
    let n = 0;
    const w = run(Array.from({ length: 40 }, () => `moving-${n++}`));
    for (let i = 0; i < QUIET_LAYOUT_MAX_FRAMES - 1; i += 1) w.step();
    expect(w.quietAt()).toBeNull();
    w.step();
    expect(w.quietAt()).toBe(QUIET_LAYOUT_MAX_FRAMES);
  });

  it("cancel stops the wait", () => {
    const w = run(["a"]);
    w.cancel();
    w.step();
    w.step();
    expect(w.quietAt()).toBeNull();
  });
});
