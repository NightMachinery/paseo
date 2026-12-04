import { describe, expect, it } from "vitest";
import { attentionTarget, needsAttention, type AttentionBucket } from "./attention-order";

const BUCKETS: Record<string, AttentionBucket> = {
  w1: "done",
  w2: "needs_input",
  w3: "running",
  w4: "attention",
  w5: "done",
  w6: "failed",
};
const ORDER = ["w1", "w2", "w3", "w4", "w5", "w6"];

function target(current: string | null, direction: 1 | -1, count = 1, order = ORDER) {
  return attentionTarget({
    order,
    bucketOf: (key) => BUCKETS[key] ?? null,
    current,
    direction,
    count,
  });
}

describe("attention", () => {
  it("counts waiting, unread and failed workspaces, not running or idle ones", () => {
    expect(needsAttention("needs_input")).toBe(true);
    expect(needsAttention("attention")).toBe(true);
    expect(needsAttention("failed")).toBe(true);
    expect(needsAttention("running")).toBe(false);
    expect(needsAttention("done")).toBe(false);
  });

  it("goes to the next one in sidebar order, and wraps", () => {
    expect(target("w1", 1)).toBe("w2");
    expect(target("w2", 1)).toBe("w4");
    expect(target("w4", 1)).toBe("w6");
    expect(target("w6", 1)).toBe("w2");
  });

  it("goes back with N, and wraps", () => {
    expect(target("w5", -1)).toBe("w4");
    expect(target("w2", -1)).toBe("w6");
    expect(target("w1", -1)).toBe("w6");
  });

  it("repeats with a count", () => {
    expect(target("w1", 1, 2)).toBe("w4");
    expect(target("w1", 1, 4)).toBe("w2");
    expect(target("w1", -1, 2)).toBe("w4");
  });

  it("starts at the top (n) or bottom (N) from a page outside the list", () => {
    expect(target(null, 1)).toBe("w2");
    expect(target(null, -1)).toBe("w6");
    expect(target("elsewhere", 1)).toBe("w2");
  });

  it("comes back to the current one when it is the only one", () => {
    expect(target("w2", 1, 1, ["w1", "w2", "w3"])).toBe("w2");
    expect(target("w2", -1, 1, ["w1", "w2", "w3"])).toBe("w2");
  });

  it("finds nothing when no workspace needs attention", () => {
    expect(target("w1", 1, 1, ["w1", "w3", "w5", "unknown"])).toBeNull();
  });
});
