// YPaseo fork: see YPASEO.md (old recordings). When a chat's recordings are looked at and written
// out. Reading a long chat takes a moment, so it is read only when enough was added to matter.
import { stat } from "node:fs/promises";
import { z } from "zod";
import type { CodexThreadForkParams } from "../../server/agent/providers/codex/app-server-transport.js";
import type { CodexRewindPrefix } from "../../server/agent/providers/codex/rewind-prefix.js";
import type { CodexRewindClient } from "../../server/agent/providers/codex/rewind.js";
import {
  readModelItems,
  recordedSeconds,
  SWAP_ABOVE_SECONDS,
  type SwappedThread,
  swapOldRecordings,
} from "./swap.js";

/** Below this rate speech is hardly ever recorded: 32 kbit/s, written as base64. */
const LEAST_BYTES_PER_SECOND = 5000;

const Thread = z.object({
  thread: z.object({ historyMode: z.string().optional(), path: z.string().nullish() }),
});

export interface OldRecordingsChat {
  client: CodexRewindClient;
  threadId: string;
  /** Asked only when recordings are written out: it can mean reading the whole chat. */
  details(): Promise<{
    prefixes: readonly CodexRewindPrefix[];
    messageIds: readonly string[];
    fork: Omit<CodexThreadForkParams, "threadId">;
  }>;
}

export class OldRecordings {
  private seen: { threadId: string; bytes: number; seconds: number } | null = null;

  constructor(private readonly swapAbove = SWAP_ABOVE_SECONDS) {}

  /** The chat in a new thread, or null when it can go on as it is. */
  async writeOut(chat: OldRecordingsChat, keepSeconds: number): Promise<SwappedThread | null> {
    const { client, threadId } = chat;
    const { thread } = Thread.parse(
      await client.request("thread/read", { threadId, includeTurns: false }),
    );
    if (thread.historyMode !== "paginated" || !thread.path) return null;
    const bytes = await stat(thread.path).then(
      ({ size }) => size,
      () => 0,
    );
    const before = this.seen?.threadId === threadId ? this.seen : { bytes: 0, seconds: 0 };
    const atMost = before.seconds + (bytes - before.bytes) / LEAST_BYTES_PER_SECOND;
    if (atMost < this.swapAbove) return null;

    const items = await readModelItems(client, threadId);
    const seconds = recordedSeconds(items);
    this.seen = { threadId, bytes, seconds };
    if (seconds < this.swapAbove) return null;
    const next = await swapOldRecordings({
      client,
      threadId,
      items,
      keepSeconds,
      ...(await chat.details()),
    });
    return next;
  }
}
