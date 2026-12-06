import { describe, expect, it } from "vitest";
import {
  notePromptNavigationOutcome,
  plainGotoScrollsTop,
  promptGotoFeedback,
  promptGotoTarget,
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

describe("promptGotoTarget", () => {
  // Prompt seqs are timeline positions: replies sit between them, so they are not 1, 2, 3.
  const seqs = [40, 7, 25, 61];

  it("counts prompts from the chat's start, as Vim counts lines", () => {
    expect(promptGotoTarget(seqs, 1)).toEqual({ seq: 7, total: 4, clamped: false, from: "start" });
    expect(promptGotoTarget(seqs, 3)).toEqual({ seq: 40, total: 4, clamped: false, from: "start" });
    expect(promptGotoTarget(seqs, 4)).toEqual({ seq: 61, total: 4, clamped: false, from: "start" });
  });

  it("goes to the last prompt when the count is past the end", () => {
    expect(promptGotoTarget(seqs, 99)).toEqual({ seq: 61, total: 4, clamped: true, from: "start" });
    expect(promptGotoTarget([12], 2)).toEqual({ seq: 12, total: 1, clamped: true, from: "start" });
  });

  it("finds nothing in a chat without prompts", () => {
    expect(promptGotoTarget([], 3)).toBeNull();
    expect(promptGotoTarget([], 3, "end")).toBeNull();
  });

  it("counts from the newest prompt for G: 1 is the latest", () => {
    expect(promptGotoTarget(seqs, 1, "end")).toEqual({
      seq: 61,
      total: 4,
      clamped: false,
      from: "end",
    });
    expect(promptGotoTarget(seqs, 3, "end")?.seq).toBe(25);
    expect(promptGotoTarget(seqs, 4, "end")?.seq).toBe(7);
  });

  it("goes to the oldest prompt when a count from the newest is past it", () => {
    expect(promptGotoTarget(seqs, 9, "end")).toEqual({
      seq: 7,
      total: 4,
      clamped: true,
      from: "end",
    });
  });

  it("counts by position, not by seq, when the index starts late in the timeline", () => {
    // Seqs that start high (rows before the first prompt): the first prompt is still number 1.
    expect(promptGotoTarget([905, 930, 950], 1)).toEqual({
      seq: 905,
      total: 3,
      clamped: false,
      from: "start",
    });
    expect(promptGotoTarget([905, 930, 950], 2)?.seq).toBe(930);
  });
});

describe("promptGotoFeedback", () => {
  it("is silent when the count landed and explains a clamp or an empty chat", () => {
    expect(promptGotoFeedback({ seq: 7, total: 4, clamped: false, from: "start" })).toBeNull();
    expect(promptGotoFeedback({ seq: 61, total: 7, clamped: true, from: "start" })).toBe(
      "Only 7 prompts: went to the last",
    );
    expect(promptGotoFeedback({ seq: 12, total: 1, clamped: true, from: "start" })).toBe(
      "Only 1 prompt: went to it",
    );
    expect(promptGotoFeedback({ seq: 7, total: 4, clamped: true, from: "end" })).toBe(
      "Only 4 prompts: went to the first",
    );
    expect(promptGotoFeedback({ seq: 12, total: 1, clamped: true, from: "end" })).toBe(
      "Only 1 prompt: went to it",
    );
    expect(promptGotoFeedback(null)).toBe("No prompt of yours in this chat");
  });
});

describe("plainGotoScrollsTop", () => {
  it("jumps to the first prompt only when older history is left to load or reveal", () => {
    expect(plainGotoScrollsTop(4, true)).toBe(false);
  });

  it("scrolls to the top when the chat's start is loaded, so what sits above the prompt shows", () => {
    expect(plainGotoScrollsTop(4, false)).toBe(true);
  });

  it("scrolls to the top in a chat without a prompt of yours", () => {
    expect(plainGotoScrollsTop(0, true)).toBe(true);
    expect(plainGotoScrollsTop(0, false)).toBe(true);
  });
});
