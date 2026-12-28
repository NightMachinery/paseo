// YPaseo fork: see YPASEO.md. The mark a failed dictation leaves in the message, where its words
// would have gone. It is part of the text, so the draft keeps it; the recording is in the device's
// recent dictations.
import {
  DEFAULT_DICTATION_WRAP,
  type DictationWrapSettings,
} from "@getpaseo/protocol/speech/rpc-schemas";
import { insertWrappedDictation } from "@/composer/input/dictation-wrap";

const TOKEN = /\[voice ([a-z0-9]+) \d+:[0-5]\d, failed\]/g;

export interface FailedDictationToken {
  key: string;
  start: number;
  end: number;
}

export function failedDictationTokens(text: string): FailedDictationToken[] {
  return [...text.matchAll(TOKEN)].map((match) => ({
    key: match[1]!,
    start: match.index,
    end: match.index + match[0].length,
  }));
}

export const hasFailedDictation = (text: string) => failedDictationTokens(text).length > 0;

/** The part of a recording's id that its mark shows. */
export function failedDictationKey(recordingId: string): string {
  return recordingId.slice(recordingId.lastIndexOf("_") + 1).toLowerCase();
}

export function formatRecordingLength(durationMs: number): string {
  const seconds = Math.round(durationMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The text with the mark at its end, where a transcript is added too. */
export function addFailedDictation(
  text: string,
  recording: { id: string; durationMs: number },
): string {
  const key = failedDictationKey(recording.id);
  if (failedDictationTokens(text).some((token) => token.key === key)) return text;
  const gap = text && !/\s$/.test(text) ? " " : "";
  const length = formatRecordingLength(recording.durationMs);
  return `${text}${gap}[voice ${key} ${length}, failed] `;
}

/** The text with the transcript in place of the mark, wrapped as a new dictation would be. */
export function placeTranscript(
  text: string,
  key: string,
  transcript: string,
  // COMPAT(dictationWrap): absent on daemons that predate the setting.
  wrap: DictationWrapSettings = DEFAULT_DICTATION_WRAP,
): string {
  const token = failedDictationTokens(text).find((candidate) => candidate.key === key);
  if (!token) return text;
  if (!wrap.enabled) return text.slice(0, token.start) + transcript + text.slice(token.end);
  const before = text.slice(0, token.start).replace(/[ \t]+$/, "");
  const after = text.slice(token.end).replace(/^[ \t]+/, "");
  const block = insertWrappedDictation(before, transcript, { ...wrap, mergeConsecutive: false });
  return `${block}${after.startsWith("\n") ? "" : "\n"}${after}`;
}

/** Without the marks named by `keys`, or without any. */
export function removeFailedDictations(text: string, keys?: readonly string[]): string {
  let rest = text;
  for (const { key, start, end } of failedDictationTokens(text).toReversed()) {
    if (keys && !keys.includes(key)) continue;
    // One of the two spaces around it goes too.
    const last = rest[end] === " " && (start === 0 || /\s/.test(rest[start - 1]!)) ? end + 1 : end;
    rest = rest.slice(0, start) + rest.slice(last);
  }
  return rest;
}

/**
 * A mark is edited as one piece: deleting into it deletes it, and typing inside it types after it.
 * Null when the edit left every mark alone.
 */
export function keepMarksWhole(
  previous: string,
  next: string,
): { text: string; caret: number } | null {
  const marks = failedDictationTokens(previous);
  if (marks.length === 0 || previous === next) return null;
  const shorter = Math.min(previous.length, next.length);
  let start = 0;
  while (start < shorter && previous[start] === next[start]) start += 1;
  let kept = 0;
  while (kept < shorter - start && previous.at(-1 - kept) === next.at(-1 - kept)) kept += 1;
  const end = previous.length - kept;
  const inserted = next.slice(start, next.length - kept);
  const cut = marks.filter((mark) =>
    start === end
      ? mark.start < start && start < mark.end
      : mark.start < end && start < mark.end && !(start <= mark.start && mark.end <= end),
  );
  if (cut.length === 0) return null;
  const from = start === end ? cut[0]!.end : Math.min(start, cut[0]!.start);
  const to = start === end ? from : Math.max(end, cut.at(-1)!.end);
  return {
    text: previous.slice(0, from) + inserted + previous.slice(to),
    caret: from + inserted.length,
  };
}
