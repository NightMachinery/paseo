import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aggregateSidebarStateBuckets } from "@/utils/sidebar-agent-state";
import { createDisconnectedHostTracker, DISCONNECTED_AFTER_MS, shownStateBucket } from "./state";

describe("shownStateBucket", () => {
  it("replaces every known state, idle too, but adds no mark where there is none", () => {
    expect(shownStateBucket("running", true)).toBe("disconnected");
    expect(shownStateBucket("done", true)).toBe("disconnected");
    expect(shownStateBucket(null, true)).toBeNull();
    expect(shownStateBucket("running", false)).toBe("running");
  });
});

describe("a project on several hosts", () => {
  it("is disconnected only when none of its hosts can be reached", () => {
    expect(aggregateSidebarStateBuckets(["disconnected", "disconnected"])).toBe("disconnected");
    expect(aggregateSidebarStateBuckets(["disconnected", "done"])).toBe("done");
    expect(aggregateSidebarStateBuckets(["running", "disconnected"])).toBe("running");
    expect(aggregateSidebarStateBuckets([])).toBe("done");
  });
});

describe("createDisconnectedHostTracker", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup() {
    const calls: string[] = [];
    const tracker = createDisconnectedHostTracker((serverId, disconnected) =>
      calls.push(`${serverId}:${disconnected}`),
    );
    return { calls, tracker };
  }

  it("marks a host that never connects, once, however often it retries", () => {
    const { calls, tracker } = setup();
    for (let i = 0; i < 20; i += 1) {
      tracker.update("a", false);
      vi.advanceTimersByTime(1000);
    }
    expect(calls).toEqual(["a:true"]);
  });

  it("counts from the start of the disconnection, not from the last retry", () => {
    const { calls, tracker } = setup();
    tracker.update("a", false);
    vi.advanceTimersByTime(DISCONNECTED_AFTER_MS - 1);
    tracker.update("a", false);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["a:true"]);
  });

  it("ignores a short drop and clears the mark when the host returns", () => {
    const { calls, tracker } = setup();
    tracker.update("a", false);
    vi.advanceTimersByTime(1000);
    tracker.update("a", true);
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual(["a:false"]);
    tracker.update("a", false);
    vi.advanceTimersByTime(DISCONNECTED_AFTER_MS);
    tracker.update("a", true);
    expect(calls).toEqual(["a:false", "a:true", "a:false"]);
  });

  it("drops the timer of a removed host", () => {
    const { calls, tracker } = setup();
    tracker.update("a", false);
    tracker.forget("a");
    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual([]);
  });
});
