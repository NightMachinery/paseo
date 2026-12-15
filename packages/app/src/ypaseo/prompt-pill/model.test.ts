import { describe, expect, it } from "vitest";
import { promptNavigationTarget } from "../prompt-navigation";
import {
  filterPromptRows,
  orderPromptRows,
  promptListCenteredOffset,
  promptIndexOfSeq,
  promptPillCounterLabel,
  SCRUB_MAX_STEP_PX,
  SCRUB_MIN_STEP_PX,
  scrubStartIndex,
  scrubStepPx,
  scrubTargetIndex,
  shouldShowPromptPill,
  singleLinePreview,
  type PromptPillVisibilityInput,
} from "./model";

const prompt = (seq: number, preview: string) => ({
  seq,
  timestamp: "2026-12-14T00:00:00.000Z",
  preview,
});

const prompts = [
  prompt(3, "Fix the login bug"),
  prompt(10, "Add tests for\nthe login flow"),
  prompt(22, "Write release notes"),
  prompt(31, "Bump the version"),
];

describe("shouldShowPromptPill", () => {
  const away: PromptPillVisibilityInput = {
    outlineEnabled: true,
    railShown: false,
    promptCount: 4,
    isNearBottom: false,
    isTimelineDetached: false,
  };

  it("shows once the reader leaves the end of a chat with two or more prompts", () => {
    expect(shouldShowPromptPill(away)).toBe(true);
    expect(shouldShowPromptPill({ ...away, promptCount: 2 })).toBe(true);
  });

  it("hides at the end, unless the transcript shows a detached window", () => {
    expect(shouldShowPromptPill({ ...away, isNearBottom: true })).toBe(false);
    expect(shouldShowPromptPill({ ...away, isNearBottom: true, isTimelineDetached: true })).toBe(
      true,
    );
  });

  it("never shows beside the desktop outline rail", () => {
    expect(shouldShowPromptPill({ ...away, railShown: true })).toBe(false);
  });

  it("follows the Chat Outline setting", () => {
    expect(shouldShowPromptPill({ ...away, outlineEnabled: false })).toBe(false);
  });

  it("needs two prompts", () => {
    expect(shouldShowPromptPill({ ...away, promptCount: 1 })).toBe(false);
    expect(shouldShowPromptPill({ ...away, promptCount: 0 })).toBe(false);
  });
});

describe("counter", () => {
  it("finds the active prompt's position", () => {
    expect(promptIndexOfSeq(prompts, 22)).toBe(2);
    expect(promptIndexOfSeq(prompts, 5)).toBeNull();
    expect(promptIndexOfSeq(prompts, null)).toBeNull();
  });

  it("labels the position 1-based", () => {
    expect(promptPillCounterLabel(2, 12)).toBe("3/12");
    expect(promptPillCounterLabel(null, 12)).toBe("–/12");
  });
});

describe("previous and next", () => {
  // The pill's arrows reuse the fork's Alt+Up / Alt+Down logic.
  const seqs = prompts.map((entry) => entry.seq);
  it("steps from the prompt being read and stops at the ends", () => {
    expect(promptNavigationTarget(seqs, 22, "previous")).toBe(10);
    expect(promptNavigationTarget(seqs, 22, "next")).toBe(31);
    expect(promptNavigationTarget(seqs, 3, "previous")).toBeNull();
    expect(promptNavigationTarget(seqs, 31, "next")).toBeNull();
  });
});

describe("scrub", () => {
  it("fits a long chat into one drag within the step bounds", () => {
    expect(scrubStepPx(1)).toBe(SCRUB_MAX_STEP_PX);
    expect(scrubStepPx(3)).toBe(SCRUB_MAX_STEP_PX);
    expect(scrubStepPx(41)).toBe(8);
    expect(scrubStepPx(500)).toBe(SCRUB_MIN_STEP_PX);
  });

  it("moves one prompt per step, up to earlier prompts", () => {
    const base = { startIndex: 5, count: 12, step: 20 };
    expect(scrubTargetIndex({ ...base, dy: 0 })).toBe(5);
    expect(scrubTargetIndex({ ...base, dy: -9 })).toBe(5);
    expect(scrubTargetIndex({ ...base, dy: -11 })).toBe(4);
    expect(scrubTargetIndex({ ...base, dy: -60 })).toBe(2);
    expect(scrubTargetIndex({ ...base, dy: 41 })).toBe(7);
  });

  it("clamps to the first and last prompt", () => {
    const base = { startIndex: 5, count: 12, step: 20 };
    expect(scrubTargetIndex({ ...base, dy: -1000 })).toBe(0);
    expect(scrubTargetIndex({ ...base, dy: 1000 })).toBe(11);
    expect(scrubTargetIndex({ ...base, count: 0, dy: 50 })).toBe(0);
  });

  it("returns to the start when the drag comes back", () => {
    const base = { startIndex: 5, count: 12, step: 20 };
    expect(scrubTargetIndex({ ...base, dy: -80 })).toBe(1);
    expect(scrubTargetIndex({ ...base, dy: 3 })).toBe(5);
  });

  it("starts from the active prompt, or the newest one", () => {
    expect(scrubStartIndex(3, 12)).toBe(3);
    expect(scrubStartIndex(null, 12)).toBe(11);
    expect(scrubStartIndex(null, 0)).toBe(0);
  });
});

describe("filterPromptRows", () => {
  it("lists every prompt numbered from 1 for an empty filter", () => {
    expect(filterPromptRows(prompts, "  ").map((row) => row.number)).toEqual([1, 2, 3, 4]);
  });

  it("keeps the chat's numbers and matches every word, ignoring case", () => {
    expect(filterPromptRows(prompts, "LOGIN").map((row) => row.number)).toEqual([1, 2]);
    expect(filterPromptRows(prompts, "login tests").map((row) => row.number)).toEqual([2]);
    expect(filterPromptRows(prompts, "the flow").map((row) => row.prompt.seq)).toEqual([10]);
    expect(filterPromptRows(prompts, "nothing")).toEqual([]);
  });

  it("collapses a preview to one line for the bubble", () => {
    expect(singleLinePreview("  Add tests for\nthe   login flow ")).toBe(
      "Add tests for the login flow",
    );
  });
});

describe("prompt list order", () => {
  it("lists newest first, keeping the chat's numbers", () => {
    const rows = filterPromptRows(prompts, "");
    expect(orderPromptRows(rows, "newest-first").map((row) => row.number)).toEqual([4, 3, 2, 1]);
    expect(orderPromptRows(rows, "oldest-first").map((row) => row.number)).toEqual([1, 2, 3, 4]);
  });

  it("opens with the prompt being read centred, clamped at the ends, in the order shown", () => {
    const many = Array.from({ length: 10 }, (_, index) => prompt(index * 2, `p${index}`));
    const rows = filterPromptRows(many, "");
    const oldest = orderPromptRows(rows, "oldest-first");
    const newest = orderPromptRows(rows, "newest-first");
    // Row 7 of 10 rows of 64 px in a 256 px list: its middle (480) at the list's middle (128).
    expect(promptListCenteredOffset(oldest, 14, 256, 64)).toBe(352);
    // The same prompt is row 2 newest first: 160 - 128.
    expect(promptListCenteredOffset(newest, 14, 256, 64)).toBe(32);
    // Near the start the list shows its top; near the end it shows its bottom (640 - 256).
    expect(promptListCenteredOffset(oldest, 0, 256, 64)).toBe(0);
    expect(promptListCenteredOffset(oldest, 18, 256, 64)).toBe(384);
    // A list taller than its rows never scrolls.
    expect(promptListCenteredOffset(oldest, 10, 1000, 64)).toBe(0);
    expect(promptListCenteredOffset(rows, 999, 256, 64)).toBeUndefined();
    expect(promptListCenteredOffset(rows, 14, 0, 64)).toBeUndefined();
  });
});
