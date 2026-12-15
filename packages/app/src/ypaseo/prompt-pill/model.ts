// YPaseo fork: see YPASEO.md ("Prompt pill"). The pure logic of the prompt pill: the
// `▲ 3/12 ▼` control above the composer that steps, lists and scrubs through the prompts
// you sent, on phones and on panes too narrow for the Chat Outline rail.
import type { ChatOutlinePrompt } from "@/agent-stream/chat-outline/model";

/** The pill needs at least this many prompts, as the outline rail does. */
export const PROMPT_PILL_MIN_PROMPTS = 2;

export interface PromptPillVisibilityInput {
  /** The Chat Outline setting is on and the host serves the prompt index. */
  outlineEnabled: boolean;
  /** The desktop outline rail is shown for this pane (web panes at least 918 px wide). */
  railShown: boolean;
  promptCount: number;
  /** The reader is at the end of the transcript, where a chat opens. */
  isNearBottom: boolean;
  /** The transcript shows a window away from the live tail, so it has no end to be near. */
  isTimelineDetached: boolean;
}

/**
 * Whether the pill shows. It never shows beside the rail, so a wide desktop pane keeps
 * upstream's rail alone, and it waits until the reader has left the end, as the jump-to-latest
 * button beside it does.
 */
export function shouldShowPromptPill(input: PromptPillVisibilityInput): boolean {
  if (!input.outlineEnabled || input.railShown) {
    return false;
  }
  if (input.promptCount < PROMPT_PILL_MIN_PROMPTS) {
    return false;
  }
  return !input.isNearBottom || input.isTimelineDetached;
}

/** The position of the prompt being read, or null when none is (or it is not indexed). */
export function promptIndexOfSeq(
  prompts: readonly ChatOutlinePrompt[],
  seq: number | null,
): number | null {
  if (seq === null) {
    return null;
  }
  const index = prompts.findIndex((prompt) => prompt.seq === seq);
  return index >= 0 ? index : null;
}

/** The counter's text: `3/12`, or `–/12` before the transcript has reported a position. */
export function promptPillCounterLabel(activeIndex: number | null, count: number): string {
  return `${activeIndex === null ? "–" : activeIndex + 1}/${count}`;
}

// A scrub fits every prompt into about this much finger travel, so a long chat stays reachable
// in one drag, but never makes one prompt shorter than the minimum or longer than the maximum
// step: below the minimum the target jitters under a resting thumb, above the maximum a short
// chat needs needlessly long drags.
const SCRUB_TRAVEL_PX = 320;
export const SCRUB_MIN_STEP_PX = 6;
export const SCRUB_MAX_STEP_PX = 28;

/** Finger travel, in pixels, from one prompt to the next while scrubbing. */
export function scrubStepPx(count: number): number {
  if (count <= 1) {
    return SCRUB_MAX_STEP_PX;
  }
  return Math.min(SCRUB_MAX_STEP_PX, Math.max(SCRUB_MIN_STEP_PX, SCRUB_TRAVEL_PX / (count - 1)));
}

export interface ScrubInput {
  /** The prompt index the drag started on. */
  startIndex: number;
  count: number;
  /** Vertical travel since the drag began; negative is up. */
  dy: number;
  step: number;
}

/**
 * The prompt under the thumb. Up goes to earlier prompts, as ▲ does, and the target is clamped
 * to the chat's first and last prompt. Back at the start the target is the start again, so a
 * drag that returns there and lifts does nothing.
 */
export function scrubTargetIndex({ startIndex, count, dy, step }: ScrubInput): number {
  if (count <= 0) {
    return 0;
  }
  const steps = Math.round(dy / step);
  return Math.min(count - 1, Math.max(0, startIndex + steps));
}

/**
 * Where a scrub starts: the prompt being read, or the newest one before the transcript has
 * reported a position (where a chat opens).
 */
export function scrubStartIndex(activeIndex: number | null, count: number): number {
  return activeIndex ?? Math.max(0, count - 1);
}

export interface PromptListRow {
  /** 1-based position in the chat, kept when the list is filtered. */
  number: number;
  prompt: ChatOutlinePrompt;
}

/**
 * The prompt sheet's rows for a filter: case-insensitive substring match on the preview, every
 * word of the filter required, or every prompt for an empty filter. Numbers stay the chat's
 * own, so `7` still means the seventh prompt in a filtered list.
 */
export function filterPromptRows(
  prompts: readonly ChatOutlinePrompt[],
  filter: string,
): PromptListRow[] {
  const words = filter.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const rows: PromptListRow[] = [];
  prompts.forEach((prompt, index) => {
    if (words.length > 0) {
      const preview = prompt.preview.toLocaleLowerCase();
      if (!words.every((word) => preview.includes(word))) {
        return;
      }
    }
    rows.push({ number: index + 1, prompt });
  });
  return rows;
}

/** The order the prompt sheet lists prompts in. It opens newest first, where a chat's work is. */
export type PromptListOrder = "newest-first" | "oldest-first";
export const DEFAULT_PROMPT_LIST_ORDER: PromptListOrder = "newest-first";

/** Rows (in chat order, as filterPromptRows returns them) in the order the sheet shows. */
export function orderPromptRows(
  rows: readonly PromptListRow[],
  order: PromptListOrder,
): PromptListRow[] {
  if (order === "oldest-first") {
    return [...rows];
  }
  // A loop rather than toReversed, which not every Hermes the app ships on provides.
  const reversed: PromptListRow[] = [];
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    reversed.push(rows[index]!);
  }
  return reversed;
}

/**
 * Where the sheet opens: the scroll offset that puts the row of the prompt being read in the
 * middle of a list `viewportHeight` tall, clamped so the list never scrolls past either end.
 * Undefined when that prompt is not in the rows or the list has no height yet.
 */
export function promptListCenteredOffset(
  rows: readonly PromptListRow[],
  openedAtSeq: number | null,
  viewportHeight: number,
  rowHeight: number,
): number | undefined {
  const index = rows.findIndex((row) => row.prompt.seq === openedAtSeq);
  if (index < 0 || viewportHeight <= 0) return undefined;
  const centered = index * rowHeight + rowHeight / 2 - viewportHeight / 2;
  const max = Math.max(0, rows.length * rowHeight - viewportHeight);
  return Math.round(Math.min(max, Math.max(0, centered)));
}

/** A preview on one line, for the scrub bubble: whitespace runs collapse to one space. */
export function singleLinePreview(preview: string): string {
  return preview.replace(/\s+/g, " ").trim();
}
