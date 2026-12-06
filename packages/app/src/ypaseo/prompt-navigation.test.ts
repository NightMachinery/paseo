import { describe, expect, it } from "vitest";
import {
  notePromptNavigationOutcome,
  PROMPT_JUMP_SETTLE_MS,
  promptNavigationDirection,
  promptNavigationFrom,
  promptNavigationOutcome,
  promptNavigationTarget,
} from "./prompt-navigation";

const press = (
  key: string,
  mods: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {},
) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe("promptNavigationDirection", () => {
  it("maps Alt+Up and Alt+Down only", () => {
    expect(promptNavigationDirection(press("ArrowUp", { altKey: true }))).toBe("previous");
    expect(promptNavigationDirection(press("ArrowDown", { altKey: true }))).toBe("next");
    expect(promptNavigationDirection(press("ArrowUp"))).toBeNull();
    expect(
      promptNavigationDirection(press("ArrowUp", { altKey: true, shiftKey: true })),
    ).toBeNull();
    expect(promptNavigationDirection(press("ArrowUp", { altKey: true, metaKey: true }))).toBeNull();
    expect(promptNavigationDirection(press("ArrowLeft", { altKey: true }))).toBeNull();
  });
});

describe("promptNavigationTarget", () => {
  const seqs = [40, 10, 25];

  it("moves to the neighbouring prompt of the one being read", () => {
    expect(promptNavigationTarget(seqs, 25, "previous")).toBe(10);
    expect(promptNavigationTarget(seqs, 25, "next")).toBe(40);
  });

  it("stops at either end", () => {
    expect(promptNavigationTarget(seqs, 10, "previous")).toBeNull();
    expect(promptNavigationTarget(seqs, 40, "next")).toBeNull();
  });

  it("starts from the last prompt before a reading position is known", () => {
    expect(promptNavigationTarget(seqs, null, "previous")).toBe(40);
    expect(promptNavigationTarget(seqs, null, "next")).toBe(40);
    expect(promptNavigationTarget([], null, "previous")).toBeNull();
  });
});

describe("promptNavigationFrom", () => {
  const jump = { from: 10, to: 25, at: 1000 };

  it("starts from the last jump's target until the reading position catches up", () => {
    expect(promptNavigationFrom(10, jump, 1100)).toBe(25);
    // A count of three: each step chains from the one before.
    const seqs = [10, 25, 40, 55];
    let from: number | null = 10;
    let last: typeof jump | null = null;
    for (let step = 0; step < 3; step++) {
      const target = promptNavigationTarget(seqs, promptNavigationFrom(10, last, 1000), "next");
      expect(target).not.toBeNull();
      last = { from: 10, to: target ?? 0, at: 1000 };
      from = target;
    }
    expect(from).toBe(55);
  });

  it("follows the reading position once it has moved, or after the settle time", () => {
    expect(promptNavigationFrom(25, jump, 1100)).toBe(25);
    expect(promptNavigationFrom(40, jump, 1100)).toBe(40);
    expect(promptNavigationFrom(10, jump, 1000 + PROMPT_JUMP_SETTLE_MS)).toBe(10);
    expect(promptNavigationFrom(null, null, 0)).toBeNull();
  });
});

describe("promptNavigationOutcome", () => {
  it("reports what a handled key did, and nothing for a key no transcript handled", () => {
    const moved = new Event("keydown");
    const end = new Event("keydown");
    notePromptNavigationOutcome(moved, "moved");
    notePromptNavigationOutcome(end, "end");
    expect(promptNavigationOutcome(moved)).toBe("moved");
    expect(promptNavigationOutcome(end)).toBe("end");
    expect(promptNavigationOutcome(new Event("keydown"))).toBeNull();
  });
});
