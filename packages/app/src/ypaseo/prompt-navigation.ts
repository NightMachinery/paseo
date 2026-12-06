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
