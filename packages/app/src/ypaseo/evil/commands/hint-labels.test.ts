import { describe, expect, it } from "vitest";
import { HINT_ALPHABET, hintLabels, hintOrder, hintStep } from "./hint-labels";

function isPrefixFree(labels: readonly string[]): boolean {
  return labels.every((label, i) =>
    labels.every((other, j) => i === j || !other.startsWith(label)),
  );
}

describe("hint labels", () => {
  it("gives single home-row letters while they suffice", () => {
    expect(hintLabels(1)).toEqual(["a"]);
    expect(hintLabels(9)).toEqual([..."asdfghjkl"]);
    expect(hintLabels(HINT_ALPHABET.length)).toEqual([...HINT_ALPHABET]);
  });

  it("returns nothing for no targets", () => {
    expect(hintLabels(0)).toEqual([]);
  });

  for (const count of [2, 14, 15, 26, 27, 40, 100, 196, 197, 500]) {
    it(`gives ${count} unique, prefix-free labels`, () => {
      const labels = hintLabels(count);
      expect(labels).toHaveLength(count);
      expect(new Set(labels).size).toBe(count);
      expect(isPrefixFree(labels)).toBe(true);
      expect(labels.every((label) => /^[asdfghjklewcmp]+$/.test(label))).toBe(true);
    });
  }

  it("keeps as many single letters as it can, shortest labels first", () => {
    const labels = hintLabels(15);
    expect(labels.slice(0, 13).every((label) => label.length === 1)).toBe(true);
    expect(labels.slice(13).every((label) => label.length === 2)).toBe(true);
    const lengths = hintLabels(300).map((label) => label.length);
    expect([...lengths].sort((a, b) => a - b)).toEqual(lengths);
    expect(Math.max(...lengths)).toBe(3);
  });
});

describe("hint order", () => {
  it("puts targets in the focused region first, nearest first, document order on ties", () => {
    const order = hintOrder(
      [
        { centre: { x: 500, y: 500 }, preferred: false },
        { centre: { x: 10, y: 10 }, preferred: false },
        { centre: { x: 300, y: 0 }, preferred: true },
        { centre: { x: 100, y: 0 }, preferred: true },
        { centre: { x: 100, y: 0 }, preferred: true },
      ],
      { x: 0, y: 0 },
    );
    expect(order).toEqual([3, 4, 2, 1, 0]);
  });
});

describe("a key while hints are open", () => {
  const labels = ["a", "s", "da", "ds"];

  it("picks a complete label, in either case", () => {
    expect(hintStep({ labels, typed: "", stroke: "a" })).toEqual({ kind: "pick", label: "a" });
    expect(hintStep({ labels, typed: "d", stroke: "S" })).toEqual({ kind: "pick", label: "ds" });
  });

  it("narrows on a prefix and steps back with DEL", () => {
    expect(hintStep({ labels, typed: "", stroke: "d" })).toEqual({ kind: "narrow", typed: "d" });
    expect(hintStep({ labels, typed: "d", stroke: "DEL" })).toEqual({ kind: "narrow", typed: "" });
    expect(hintStep({ labels, typed: "", stroke: "DEL" })).toEqual({ kind: "narrow", typed: "" });
  });

  it("reports a miss and keeps what was typed", () => {
    expect(hintStep({ labels, typed: "d", stroke: "k" })).toEqual({ kind: "miss", tried: "dk" });
  });

  it("cancels on ESC, C-g and C-[, and ignores other keys", () => {
    for (const stroke of ["ESC", "C-g", "C-["]) {
      expect(hintStep({ labels, typed: "d", stroke })).toEqual({ kind: "cancel" });
    }
    for (const stroke of ["RET", "1", "C-a", "SPC", "<down>"]) {
      expect(hintStep({ labels, typed: "", stroke })).toEqual({ kind: "ignore" });
    }
  });
});
