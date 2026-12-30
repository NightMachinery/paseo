import { describe, expect, it, vi } from "vitest";
import { createEndCheck, didContentGrowBelow } from "./end-check";

function setup() {
  const frames = new Map<number, () => void>();
  let nextHandle = 1;
  const check = vi.fn();
  const endCheck = createEndCheck({
    quietFrames: 3,
    requestFrame: (callback) => {
      frames.set(nextHandle, callback);
      return nextHandle++;
    },
    cancelFrame: (handle) => frames.delete(handle),
    check,
  });
  const runFrame = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback();
  };
  return { check, endCheck, frames, runFrame };
}

describe("end check", () => {
  it("checks once, after the quiet frames", () => {
    const { check, endCheck, frames, runFrame } = setup();
    endCheck.request();
    endCheck.request();
    runFrame();
    runFrame();
    expect(check).not.toHaveBeenCalled();
    runFrame();
    expect(check).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it("waits while the list still moves", () => {
    const { check, endCheck, runFrame } = setup();
    endCheck.request();
    runFrame();
    runFrame();
    endCheck.defer();
    runFrame();
    runFrame();
    expect(check).not.toHaveBeenCalled();
    runFrame();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("does not start a check on movement alone, nor run a cancelled one", () => {
    const { check, endCheck, frames, runFrame } = setup();
    endCheck.defer();
    expect(frames.size).toBe(0);
    endCheck.request();
    endCheck.cancel();
    runFrame();
    runFrame();
    runFrame();
    expect(check).not.toHaveBeenCalled();
  });
});

describe("content that grew below", () => {
  it("is not scrolling away", () => {
    const grown = { isNearEnd: false, previousOffsetY: 500, offsetY: 500 };
    expect(didContentGrowBelow(grown)).toBe(true);
    expect(didContentGrowBelow({ ...grown, offsetY: 460 })).toBe(false);
    expect(didContentGrowBelow({ ...grown, isNearEnd: true })).toBe(false);
  });
});
