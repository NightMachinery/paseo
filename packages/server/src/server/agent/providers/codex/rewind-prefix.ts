import { open } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import {
  readPaginatedHistory,
  type CodexHistoryRow,
  type CodexThreadHistoryClient,
} from "./thread-history.js";

// Injected items live in the model context but have no thread/items/list rows.
// Keep pointers into the immutable source turns, never raw model data in a Paseo handle.
export const CodexRewindPrefixes = z
  .array(
    z.object({
      threadId: z.string(),
      turnId: z.string(),
      beforeMessageId: z.string(),
      position: z.number().int().nonnegative(),
      messageIds: z.array(z.string()).nonempty(),
    }),
  )
  .default([]);
export type CodexRewindPrefix = z.infer<typeof CodexRewindPrefixes>[number];

const Row = z.object({
  ordinal: z.number().int(),
  type: z.string(),
  payload: z.record(z.string(), z.unknown()),
  metadata: z.object({ user_input_order: z.number().optional() }).optional(),
});
type RawItem = z.infer<typeof Row>["payload"];
const UserEvent = z.object({ type: z.literal("UserMessage"), id: z.string() });
function userId(item: unknown) {
  return item &&
    typeof item === "object" &&
    "type" in item &&
    item.type === "userMessage" &&
    "id" in item &&
    typeof item.id === "string"
    ? item.id
    : null;
}

// Bound both preview I/O and the single inject request. A missing start marker
// (including a turn inherited by reference from another rollout) means no replay.
const MAX_BYTES = 16 * 1024 * 1024;

async function readTail(client: CodexThreadHistoryClient, threadId: string) {
  const { thread } = z
    .object({
      thread: z.object({
        id: z.literal(threadId),
        historyMode: z.literal("paginated"),
        path: z.string(),
      }),
    })
    .parse(await client.request("thread/read", { threadId, includeTurns: false }));
  if (!isAbsolute(thread.path) || !basename(thread.path).endsWith(`-${threadId}.jsonl`)) {
    throw new Error("Missing Codex rollout");
  }
  const file = await open(thread.path, "r");
  try {
    const { size } = await file.stat();
    const length = Math.min(size, MAX_BYTES);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, size - length);
    if (bytesRead !== length) throw new Error("Incomplete Codex rollout");
    const lines = buffer.toString("utf8").trimEnd().split("\n");
    if (size > length) lines.shift();
    return lines;
  } finally {
    await file.close();
  }
}

// Forking before the opening turn already supplies Codex's tools, instructions
// and environment. Replaying that bootstrap would send the instructions twice.
function stripBootstrap(items: RawItem[], position: number) {
  if (position !== 0 || items[0]?.type !== "additional_tools") return;
  if (
    !items
      .slice(1)
      .every(
        (item) => item.type === "message" && (item.role === "developer" || item.role === "user"),
      )
  ) {
    throw new Error("Unrecognized Codex thread bootstrap");
  }
  items.length = 0;
}

function completeItems(items: RawItem[]): boolean {
  const pending = new Map<string, string>();
  for (const item of items) {
    switch (item.type) {
      case "function_call":
      case "custom_tool_call":
        if (typeof item.call_id !== "string" || pending.has(item.call_id)) return false;
        pending.set(item.call_id, item.type + "_output");
        break;
      case "function_call_output":
      case "custom_tool_call_output":
        if (
          typeof item.call_id !== "string" ||
          pending.get(item.call_id) !== item.type ||
          item.output == null
        )
          return false;
        pending.delete(item.call_id);
        break;
      case "reasoning":
        if (typeof item.encrypted_content !== "string" || !item.encrypted_content) return false;
        break;
      case "message":
      case "additional_tools":
      case "configuration_update":
      case "web_search_call":
        break;
      default:
        return false;
    }
  }
  return pending.size === 0;
}

function* turnRows(lines: string[], turnId: string) {
  let nextOrdinal: number | undefined;
  for (const line of lines) {
    if (nextOrdinal === undefined && !line.includes(turnId)) continue;
    const row = Row.parse(JSON.parse(line));
    const { payload } = row;
    if (nextOrdinal === undefined) {
      if (row.type === "event_msg" && payload.type === "task_started" && payload.turn_id === turnId)
        nextOrdinal = row.ordinal + 1;
      continue;
    }
    if (row.ordinal !== nextOrdinal++) return;
    switch (row.type) {
      case "event_msg":
        if (
          payload.type === "task_started" ||
          payload.type === "task_complete" ||
          payload.type === "turn_aborted"
        )
          return;
        break;
      case "response_item":
      case "turn_context":
      case "token_usage_record":
      case "world_state":
        break;
      default:
        // A compaction replaces model history. Appending its summary to the fork
        // cannot reproduce that replacement.
        return;
    }
    yield row;
  }
}

/** Raw user message ids differ from display ids. The paired completion event
 * supplies the native id, even when two consecutive prompts have identical text. */
export async function readRewindItems(
  client: CodexThreadHistoryClient,
  prefix: CodexRewindPrefix,
): Promise<RawItem[] | null> {
  try {
    const lines = await readTail(client, prefix.threadId);
    const items: RawItem[] = [];
    let userIndex = 0;
    let pendingUser = false;
    for (const row of turnRows(lines, prefix.turnId)) {
      const { payload } = row;
      const user =
        row.type === "event_msg" && payload.type === "item_completed"
          ? UserEvent.safeParse(payload.item)
          : null;
      if (user?.success) {
        if (!pendingUser || payload.turn_id !== prefix.turnId) return null;
        if (user.data.id === prefix.beforeMessageId) {
          items.pop();
          return userIndex === prefix.messageIds.length && completeItems(items) ? items : null;
        }
        if (user.data.id !== prefix.messageIds[userIndex++]) return null;
        pendingUser = false;
        continue;
      }
      if (pendingUser) return null;
      if (row.type === "response_item") {
        pendingUser =
          payload.type === "message" &&
          payload.role === "user" &&
          row.metadata?.user_input_order !== undefined;
        if (pendingUser && userIndex === 0) stripBootstrap(items, prefix.position);
        items.push(payload);
      }
    }
  } catch {
    // Older, remote, oversized or unavailable rollouts only support whole turns.
  }
  return null;
}

// Codex 0.177.4 serializes absent reasoning content as null on injection.
function persistedForm(item: RawItem) {
  return item.type === "reasoning" ? { content: null, ...item } : item;
}

export async function verifyRewindItems(
  client: CodexThreadHistoryClient,
  threadId: string,
  items: RawItem[],
) {
  const lines = await readTail(client, threadId);
  const saved = lines.slice(-items.length).map((line) => Row.parse(JSON.parse(line)));
  if (
    saved.length !== items.length ||
    saved.some(
      (row, i) =>
        row.type !== "response_item" ||
        !isDeepStrictEqual(persistedForm(row.payload), persistedForm(items[i]!)),
    )
  ) {
    throw new Error("Codex did not persist the complete rewind prefix");
  }
}

async function* readPrefixRows(client: CodexThreadHistoryClient, prefix: CodexRewindPrefix) {
  let index = 0;
  for await (const row of readPaginatedHistory(client, prefix.threadId, prefix.turnId)) {
    if (row.turnId !== prefix.turnId) break;
    const id = userId(row.item);
    if (id !== null) {
      if (id === prefix.beforeMessageId && index === prefix.messageIds.length) return;
      if (id !== prefix.messageIds[index++]) break;
    }
    yield row;
  }
  throw new Error("Codex could not recover the original rewind boundary");
}

export async function* withRewindPrefixes(
  client: CodexThreadHistoryClient,
  rows: AsyncIterable<CodexHistoryRow> | Iterable<CodexHistoryRow>,
  prefixes: readonly CodexRewindPrefix[],
) {
  let position = 0;
  let index = 0;
  for await (const row of rows) {
    if (userId(row.item) !== null) {
      while (prefixes[index]?.position === position) {
        const prefix = prefixes[index++]!;
        yield* readPrefixRows(client, prefix);
        position += prefix.messageIds.length;
      }
      position++;
    }
    yield row;
  }
  for (const prefix of prefixes.slice(index)) {
    if (prefix.position !== position) throw new Error("Missing Codex history before rewind");
    yield* readPrefixRows(client, prefix);
    position += prefix.messageIds.length;
  }
}
