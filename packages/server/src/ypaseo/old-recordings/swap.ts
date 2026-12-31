// YPaseo fork: see YPASEO.md (old recordings). Codex lets a chat hold about 23 minutes of
// recordings. Past that it drops the oldest at nearly every message, without a word to the model,
// and has to send all the others again. Before a chat gets there it goes on in a new Codex thread
// that has the older recordings as transcripts and the newest as sound.
import type { CodexThreadForkParams } from "../../server/agent/providers/codex/app-server-transport.js";
import { parseCodexThreadForkResponse } from "../../server/agent/providers/codex/app-server-transport.js";
import {
  type CodexRewindPrefix,
  completeItems,
  Replacement,
  reverseRollout,
  Row,
  verifyRewindItems,
} from "../../server/agent/providers/codex/rewind-prefix.js";
import {
  type CodexRewindClient,
  firstTurn,
  sourceOf,
} from "../../server/agent/providers/codex/rewind.js";
import { keptWords } from "../voice-messages.js";
import {
  isFromUser,
  oldRecordings,
  type RawItem,
  recordingsIn,
  writeOutRecordings,
} from "./items.js";

/** Codex counts 64 MiB of 24 kHz sound, 23.3 minutes. This leaves room for a long message. */
export const SWAP_ABOVE_SECONDS = 18 * 60;
/** A chat at Codex's limit has records of 60 MB, and more once its recordings are compressed less. */
const MAX_RECORD_BYTES = 256 * 1024 * 1024;

/** Codex's own setup, which a new thread writes again. */
const isSetup = (item: RawItem) =>
  item.type === "additional_tools" ||
  (item.type === "message" && !isFromUser(item) && item.role !== "assistant");

function withoutLeadingSetup(items: RawItem[]): RawItem[] {
  const first = items.findIndex((item) => !isSetup(item));
  return first < 0 ? [] : items.slice(first);
}

function compactedItems(payload: RawItem): RawItem[] {
  const { replacement_history: history, replacement_history_metadata: metadata } =
    Replacement.parse(payload);
  const summary = history.findLastIndex((item) => item.type === "compaction");
  // Codex puts its setup between the prompts it kept before a summary, and at the start otherwise.
  if (summary < 0) return withoutLeadingSetup(history);
  return history.filter((item, index) => {
    const meta = metadata[index];
    return (
      index > summary ||
      !isSetup(item) ||
      meta?.user_input_order !== undefined ||
      Boolean(meta?.retained_source) ||
      meta?.client_authored === true
    );
  });
}

/** What the model reads now, without Codex's setup. */
export async function readModelItems(
  client: CodexRewindClient,
  threadId: string,
): Promise<RawItem[]> {
  const later: RawItem[] = [];
  for await (const line of reverseRollout(client, threadId, MAX_RECORD_BYTES)) {
    if (!line) throw new Error("A record of this Codex chat is too large");
    const row = Row.parse(JSON.parse(line.toString()));
    if (row.type === "response_item") later.push(row.payload);
    if (row.type === "compacted") return compactedItems(row.payload).concat(later.toReversed());
  }
  return withoutLeadingSetup(later.toReversed());
}

export function recordedSeconds(items: readonly RawItem[]): number {
  return recordingsIn(items).reduce((sum, { seconds }) => sum + seconds, 0);
}

export interface SwappedThread {
  threadId: string;
  prefixes: CodexRewindPrefix[];
  /** What the new thread holds as sound. */
  seconds: number;
  swapped: number;
}

/** The chat in a new thread with its older recordings written out, or null if none is old enough. */
export async function swapOldRecordings(input: {
  client: CodexRewindClient;
  threadId: string;
  items: readonly RawItem[];
  keepSeconds: number;
  prefixes: readonly CodexRewindPrefix[];
  /** The messages of the chat, in order. */
  messageIds: readonly string[];
  fork: Omit<CodexThreadForkParams, "threadId">;
}): Promise<SwappedThread | null> {
  const { client, threadId, prefixes, messageIds } = input;
  const old = oldRecordings(input.items, input.keepSeconds);
  if (!old.length) return null;
  const paths = [...new Set(old.flatMap(({ path }) => path ?? []))];
  const words = new Map(
    await Promise.all(paths.map(async (path) => [path, (await keptWords(path)) ?? ""] as const)),
  );
  const items = writeOutRecordings(input.items, old, words);
  if (!completeItems(items)) throw new Error("This Codex chat has items that cannot be moved");

  // A fork can itself start with items it was given, so go back to the first thread.
  const origin = sourceOf(threadId, prefixes, 0).threadId;
  const response = await client.request("thread/fork", {
    ...input.fork,
    threadId: origin,
    beforeTurnId: await firstTurn(client, origin),
    excludeTurns: true,
    persistExtendedHistory: true,
  });
  const next = parseCodexThreadForkResponse(response).thread.id;
  await client.request("thread/inject_items", { threadId: next, items });
  await verifyRewindItems(client, next, { items });

  const shown = prefixes.reduce((sum, prefix) => sum + prefix.messageIds.length, 0);
  const [first, ...rest] = messageIds.slice(shown);
  if (first === undefined) throw new Error("This Codex chat has no messages of its own");
  const own: CodexRewindPrefix = {
    threadId,
    turnId: "",
    beforeMessageId: "",
    position: shown,
    messageIds: [first, ...rest],
    whole: true,
  };
  return {
    threadId: next,
    prefixes: [...prefixes, own],
    seconds: recordedSeconds(items),
    swapped: old.length,
  };
}
