import { describe, expect, it } from "vitest";
import { groupHeadsetMicTest } from "./groups";

describe("groupHeadsetMicTest", () => {
  it("groups methods by outcome, best outcome first, dropping empty groups", () => {
    expect(
      groupHeadsetMicTest([
        { method: "M0", outcome: "zeros" },
        { method: "M1", outcome: "heard" },
        { method: "M2", outcome: "no_data" },
        { method: "M3", outcome: "zeros" },
        { method: "M5", outcome: "phone_mic" },
      ]),
    ).toEqual([
      { outcome: "heard", methods: ["M1"] },
      { outcome: "zeros", methods: ["M0", "M3"] },
      { outcome: "no_data", methods: ["M2"] },
      { outcome: "phone_mic", methods: ["M5"] },
    ]);
  });

  it("returns nothing for no results", () => {
    expect(groupHeadsetMicTest([])).toEqual([]);
  });
});
