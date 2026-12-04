// YPaseo fork: see YPASEO.md. How M-x narrows and orders what it lists, the way Doom's
// counsel-M-x does with amx and orderless, ported from agent-desk's mx.js:
// - typed words narrow the list; each word matches in any order, as plain text, as a regular
//   expression or as the label's initials ("srt" for "Split right tab"), over the label, the id and
//   the aliases (orderless);
// - the order is amx's: the 7 most recently run first, most recent first, then by how often each
//   ran, then by how well the words matched, then shorter labels, then A to Z;
// - M-p and M-n walk what was typed before a pick, newest first.
// Pure: the palette (engine/palette.web.ts) keeps the history in localStorage through these.

export const MX_HISTORY_KEY = "ypaseo.evil.mx";
export const MX_RECENT = 7;
const MX_INPUTS = 100;

/** What M-x can list: a command or a stock entry, by a stable key. */
export interface MxItem {
  /** Identity in the history ("split-right", "stock:workspace:model:x"). */
  key: string;
  label: string;
  id: string;
  aliases: readonly string[];
}

export interface MxHistory {
  /** Keys most recently run, newest first, at most MX_RECENT. */
  recent: string[];
  /** How often each key ran. */
  counts: Record<string, number>;
  /** What was typed before a pick, newest first. */
  inputs: string[];
}

/** A highlighted part of a label: [start, end). */
export interface MxRange {
  start: number;
  end: number;
}

export interface MxMatch<T extends MxItem> {
  item: T;
  highlights: readonly MxRange[];
  /** How well the words matched: higher is better. */
  quality: number;
}

export function freshMxHistory(): MxHistory {
  return { recent: [], counts: {}, inputs: [] };
}

interface TermHit {
  quality: number;
  ranges: MxRange[];
}

function wordStarts(label: string): number[] {
  const starts: number[] = [];
  for (let i = 0; i < label.length; i++) {
    const isWordChar = /[a-z0-9]/i.test(label[i]);
    const afterSeparator = i === 0 || !/[a-z0-9]/i.test(label[i - 1]);
    if (isWordChar && afterSeparator) {
      starts.push(i);
    }
  }
  return starts;
}

function safeRegExp(term: string): RegExp | null {
  try {
    return new RegExp(term, "i");
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

function labelSubstring(label: string, term: string): TermHit | null {
  const at = label.toLowerCase().indexOf(term);
  if (at < 0) {
    return null;
  }
  const ranges = [{ start: at, end: at + term.length }];
  if (at === 0) {
    return { quality: 4, ranges };
  }
  return { quality: wordStarts(label).includes(at) ? 3 : 2, ranges };
}

function labelInitials(label: string, term: string): TermHit | null {
  const letters = term.replace(/[^a-z0-9]/g, "");
  if (letters.length < 2 || letters !== term) {
    return null;
  }
  const starts = wordStarts(label);
  const initials = starts.map((start) => label[start].toLowerCase()).join("");
  const at = initials.indexOf(letters);
  if (at < 0) {
    return null;
  }
  const ranges = starts.slice(at, at + letters.length).map((start) => ({ start, end: start + 1 }));
  return { quality: 2, ranges };
}

function labelPattern(label: string, pattern: RegExp | null): TermHit | null {
  const found = pattern?.exec(label);
  if (!found || found[0].length === 0) {
    return null;
  }
  return { quality: 1, ranges: [{ start: found.index, end: found.index + found[0].length }] };
}

function otherFields(item: MxItem, term: string, pattern: RegExp | null): TermHit | null {
  const fields = [item.id, ...item.aliases];
  if (fields.some((field) => field.toLowerCase().includes(term))) {
    return { quality: 1.5, ranges: [] };
  }
  if (pattern && fields.some((field) => pattern.test(field))) {
    return { quality: 0.5, ranges: [] };
  }
  return null;
}

/** How one typed word matches an item, or null when it does not. */
function matchTerm(item: MxItem, word: string): TermHit | null {
  const term = word.toLowerCase();
  const pattern = safeRegExp(word);
  return (
    labelSubstring(item.label, term) ??
    labelInitials(item.label, term) ??
    labelPattern(item.label, pattern) ??
    otherFields(item, term, pattern)
  );
}

function mergeRanges(ranges: readonly MxRange[]): MxRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: MxRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** The typed words of a query. */
export function mxTerms(query: string): string[] {
  return query.split(/\s+/).filter(Boolean);
}

/** The item as a match of query, or null when a word does not match. */
export function matchMx<T extends MxItem>(item: T, query: string): MxMatch<T> | null {
  const hits: TermHit[] = [];
  for (const word of mxTerms(query)) {
    const hit = matchTerm(item, word);
    if (!hit) {
      return null;
    }
    hits.push(hit);
  }
  const quality = hits.reduce((sum, hit) => sum + hit.quality, 0);
  const highlights = mergeRanges(hits.flatMap((hit) => hit.ranges));
  return { item, highlights, quality };
}

function recencyOf(history: MxHistory, key: string): number {
  const at = history.recent.slice(0, MX_RECENT).indexOf(key);
  return at < 0 ? MX_RECENT : at;
}

function compareMatches<T extends MxItem>(history: MxHistory) {
  return function compare(a: MxMatch<T>, b: MxMatch<T>): number {
    const recency = recencyOf(history, a.item.key) - recencyOf(history, b.item.key);
    const frequency = (history.counts[b.item.key] ?? 0) - (history.counts[a.item.key] ?? 0);
    return (
      recency ||
      frequency ||
      b.quality - a.quality ||
      a.item.label.length - b.item.label.length ||
      a.item.label.localeCompare(b.item.label)
    );
  };
}

/** The items matching query, in amx order. An empty query matches every item. */
export function orderMx<T extends MxItem>(
  items: readonly T[],
  query: string,
  history: MxHistory,
): MxMatch<T>[] {
  const matches: MxMatch<T>[] = [];
  for (const item of items) {
    const match = matchMx(item, query);
    if (match) {
      matches.push(match);
    }
  }
  return matches.sort(compareMatches<T>(history));
}

/** The history after running key, having typed input. */
export function recordMx(history: MxHistory, key: string, input: string): MxHistory {
  const recent = [key, ...history.recent.filter((k) => k !== key)].slice(0, MX_RECENT);
  const counts = { ...history.counts, [key]: (history.counts[key] ?? 0) + 1 };
  const typed = input.trim();
  const inputs = typed
    ? [typed, ...history.inputs.filter((x) => x !== typed)].slice(0, MX_INPUTS)
    : history.inputs;
  return { recent, counts, inputs };
}

export interface MxInputStep {
  /** -1 is the draft being typed; 0 the newest input. */
  at: number;
  text: string;
}

/** M-p (by 1) goes back through the inputs, M-n (by -1) forward to the draft. */
export function stepMxInput(input: {
  inputs: readonly string[];
  at: number;
  by: 1 | -1;
  draft: string;
}): MxInputStep {
  const at = Math.max(-1, Math.min(input.inputs.length - 1, input.at + input.by));
  return { at, text: at < 0 ? input.draft : input.inputs[at] };
}

/** Where the history is kept: localStorage in the app, a map in tests. */
export interface MxStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isCounts(value: unknown): value is Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((count) => typeof count === "number");
}

function parseHistory(text: string): MxHistory | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const recent: unknown = Reflect.get(parsed, "recent");
  const counts: unknown = Reflect.get(parsed, "counts");
  const inputs: unknown = Reflect.get(parsed, "inputs");
  if (!isStringArray(recent) || !isCounts(counts) || !isStringArray(inputs)) {
    return null;
  }
  return { recent, counts, inputs };
}

/** The saved history; an empty one when none is saved or it is damaged. key: M-x's by default,
 * or a picker's own (commands/picker-order.ts). */
export function loadMxHistory(storage: MxStorage | null, key = MX_HISTORY_KEY): MxHistory {
  const text = storage?.getItem(key) ?? null;
  return (text === null ? null : parseHistory(text)) ?? freshMxHistory();
}

/** Saves the history. A full or disabled storage only means the order stops learning. */
export function saveMxHistory(
  history: MxHistory,
  storage: MxStorage | null,
  key = MX_HISTORY_KEY,
): void {
  try {
    storage?.setItem(key, JSON.stringify(history));
  } catch (error) {
    if (!(error instanceof DOMException)) {
      throw error;
    }
  }
}
