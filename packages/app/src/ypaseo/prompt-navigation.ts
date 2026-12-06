// YPaseo fork: see YPASEO.md. Alt+Up / Alt+Down jump to the previous / next of
// your prompts, exactly as clicking a tick in the Chat Outline does.
// Upstream request: getpaseo/paseo Discussion #9198. The key handling is web
// only (prompt-navigation-keys.web.ts); this file holds the logic it shares.
export type PromptNavigationDirection = "previous" | "next";

interface PromptNavigationKey {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export function promptNavigationDirection(
  event: PromptNavigationKey,
): PromptNavigationDirection | null {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  if (event.key === "ArrowUp") {
    return "previous";
  }
  return event.key === "ArrowDown" ? "next" : null;
}

/**
 * The prompt to jump to from the one being read. With nothing being read yet
 * (the outline has not reported a position), both directions start from the
 * end, where a chat opens.
 */
export function promptNavigationTarget(
  promptSeqs: readonly number[],
  activeSeq: number | null,
  direction: PromptNavigationDirection,
): number | null {
  const seqs = [...promptSeqs].sort((a, b) => a - b);
  if (seqs.length === 0) {
    return null;
  }
  if (activeSeq === null) {
    return seqs.at(-1) ?? null;
  }
  if (direction === "previous") {
    return seqs.findLast((seq) => seq < activeSeq) ?? null;
  }
  return seqs.find((seq) => seq > activeSeq) ?? null;
}

/** A jump just made: the prompt being read when it started, the prompt it went to, and when. */
export interface PromptJump {
  from: number | null;
  to: number;
  at: number;
}

/** How long a jump's target stands in for a reading position that has not caught up yet. */
export const PROMPT_JUMP_SETTLE_MS = 1000;

/**
 * The prompt a step starts from. The transcript reports the new reading position only after it
 * has scrolled, so a count or a held key sends the next step while the position still names the
 * prompt the last jump left: until it moves (or a second passes), the step starts from the last
 * jump's target instead, and a count of three goes three prompts.
 */
export function promptNavigationFrom(
  activeSeq: number | null,
  lastJump: PromptJump | null,
  now: number,
): number | null {
  if (lastJump && activeSeq === lastJump.from && now - lastJump.at < PROMPT_JUMP_SETTLE_MS) {
    return lastJump.to;
  }
  return activeSeq;
}

/** What a prompt navigation key did: moved to another prompt, or found none that way. A key no
 * transcript handled has no outcome. */
export type PromptNavigationOutcome = "moved" | "end";

const outcomes = new WeakMap<Event, PromptNavigationOutcome>();

export function notePromptNavigationOutcome(event: Event, outcome: PromptNavigationOutcome): void {
  outcomes.set(event, outcome);
}

/** Read by a sender of synthetic keys (evil's J and K) after dispatching one. */
export function promptNavigationOutcome(event: Event): PromptNavigationOutcome | null {
  return outcomes.get(event) ?? null;
}

/**
 * Which end a counted goto counts from: `Ngg` from the chat's start (the first prompt is 1), `NG`
 * from its newest prompt (the latest is 1).
 */
export type PromptGotoFrom = "start" | "end";

/** Where a counted `G` or `gg` goes: the nth of your prompts, or the farthest when there are fewer. */
export interface PromptGotoTarget {
  seq: number;
  /** How many prompts the chat has. */
  total: number;
  /** Whether n was past the far end, so the target is the farthest prompt instead. */
  clamped: boolean;
  from: PromptGotoFrom;
}

/**
 * The nth prompt of the chat, counted from 1 at its start (`from` "start", as Vim counts lines)
 * or at its newest prompt ("end"). The prompt index the outline holds covers the whole timeline,
 * including history not loaded yet, so the count is from the chat's real start. Null when the
 * chat has no prompt of yours.
 */
export function promptGotoTarget(
  promptSeqs: readonly number[],
  n: number,
  from: PromptGotoFrom = "start",
): PromptGotoTarget | null {
  const seqs = [...promptSeqs].sort((a, b) => (from === "start" ? a - b : b - a));
  const farthest = seqs.at(-1);
  if (farthest === undefined) {
    return null;
  }
  const index = Math.max(1, Math.floor(n)) - 1;
  const seq = seqs[index];
  if (seq === undefined) {
    return { seq: farthest, total: seqs.length, clamped: true, from };
  }
  return { seq, total: seqs.length, clamped: false, from };
}

/** What a counted `G` or `gg` should tell you, or null when it went where you asked. */
export function promptGotoFeedback(target: PromptGotoTarget | null): string | null {
  if (target === null) {
    return "No prompt of yours in this chat";
  }
  if (!target.clamped) {
    return null;
  }
  if (target.total === 1) {
    return "Only 1 prompt: went to it";
  }
  const farthest = target.from === "start" ? "last" : "first";
  return `Only ${target.total} prompts: went to the ${farthest}`;
}

/**
 * Evil's counted `G` and `gg` ask the focused transcript for its nth prompt with this event, sent
 * to the document; the transcript that owns the keys (usePromptNavigationKeys) answers it.
 */
export const PROMPT_GOTO_EVENT = "ypaseo:prompt-goto";

export interface PromptGotoRequest {
  n: number;
  /** The end the count starts at; the start when absent. */
  from?: PromptGotoFrom;
  /**
   * A plain `gg`: the first prompt, but the sender scrolls to the very top itself when the
   * transcript already holds the chat's start (see plainGotoScrollsTop).
   */
  plain?: boolean;
}

/** The answer to a prompt goto request: the target, or null when the chat has no prompt. */
export interface PromptGotoAnswer {
  target: PromptGotoTarget | null;
  /** True when the transcript did not jump and the sender should scroll to its top instead. */
  scrollTop?: boolean;
}

/**
 * Whether a plain `gg` scrolls the transcript to its top rather than jumping to the first prompt.
 * When no older history is left to load or reveal, the top holds the first prompt and anything
 * shown above it, which is where `gg` should end. With none of your prompts, `gg` keeps meaning
 * the top. Otherwise the jump goes to the first prompt and loads the history it needs.
 */
export function plainGotoScrollsTop(promptCount: number, hasOlderHistory: boolean): boolean {
  return promptCount === 0 || !hasOlderHistory;
}

const gotoAnswers = new WeakMap<Event, PromptGotoAnswer>();

export function notePromptGotoAnswer(event: Event, answer: PromptGotoAnswer): void {
  gotoAnswers.set(event, answer);
}

/** Asks the focused transcript to go to its nth prompt. Null when no transcript answered. */
export function requestPromptGoto(
  n: number,
  from: PromptGotoFrom,
  plain = false,
): PromptGotoAnswer | null {
  const event = new CustomEvent<PromptGotoRequest>(PROMPT_GOTO_EVENT, {
    detail: { n, from, plain },
    cancelable: true,
  });
  document.dispatchEvent(event);
  return gotoAnswers.get(event) ?? null;
}
