// YPaseo fork: see YPASEO.md (old recordings). When a chat's recordings are looked at and written
// out. Codex only adds to a chat's file, so each look reads what came since the last one.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { formatMinutes, SWAP_ABOVE_SECONDS } from "@getpaseo/protocol/ypaseo/old-recordings";
import { z } from "zod";
import type { WrittenOutRecordings } from "../../server/agent/agent-sdk-types.js";
import type { CodexThreadForkParams } from "../../server/agent/providers/codex/app-server-transport.js";
import type { CodexRewindPrefix } from "../../server/agent/providers/codex/rewind-prefix.js";
import type { CodexRewindClient } from "../../server/agent/providers/codex/rewind.js";
import {
  compactedItems,
  readModelItems,
  recordedSeconds,
  type SwappedThread,
  swapOldRecordings,
} from "./swap.js";

const Thread = z.object({
  thread: z.object({ historyMode: z.string().optional(), path: z.string().nullish() }),
});
const Row = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

interface Look {
  threadId: string;
  path: string;
  bytes: number;
  seconds: number;
}

async function lookOn(from: Look): Promise<Look> {
  const { size } = await stat(from.path);
  if (size === from.bytes) return from;
  let { bytes, seconds } = size < from.bytes ? { bytes: 0, seconds: 0 } : from;
  const lines = createInterface({
    input: createReadStream(from.path, { start: bytes, end: size - 1 }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const end = bytes + Buffer.byteLength(line) + 1;
    // Codex is still writing this line. The next look starts with it.
    if (end > size) break;
    bytes = end;
    if (!line.includes('"input_audio"') && !line.includes('"compacted"')) continue;
    const row = Row.safeParse(JSON.parse(line)).data;
    if (row?.type === "response_item") seconds += recordedSeconds([row.payload]);
    if (row?.type === "compacted") seconds = recordedSeconds(compactedItems(row.payload));
  }
  return { ...from, bytes, seconds };
}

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
  private last: Look | null = null;
  private looking: Promise<unknown> = Promise.resolve();
  /** What the chat holds once Codex has written down everything it was sent. */
  private sent: { threadId: string; seconds: number } | null = null;

  constructor(private readonly swapAbove = SWAP_ABOVE_SECONDS) {}

  /** The seconds the model has as sound, or null for a chat that Codex keeps in an older way. */
  sound(client: CodexRewindClient, threadId: string): Promise<number | null> {
    const look = this.looking.then(async () => {
      if (this.last?.threadId !== threadId) {
        const { thread } = Thread.parse(
          await client.request("thread/read", { threadId, includeTurns: false }),
        );
        if (thread.historyMode !== "paginated" || !thread.path) return null;
        this.last = { threadId, path: thread.path, bytes: 0, seconds: 0 };
      }
      this.last = await lookOn(this.last);
      return this.last.seconds;
    });
    this.looking = look.catch(() => undefined);
    return look;
  }

  /**
   * Whether a running turn can take `newSeconds` more. Recordings can only be written out between
   * turns, and one sent a moment ago may not be in the chat's file yet.
   */
  async fits(client: CodexRewindClient, threadId: string, newSeconds: number): Promise<boolean> {
    const written = await this.sound(client, threadId);
    return written === null || this.holds(threadId, written) + newSeconds <= this.swapAbove;
  }

  /** A running turn took a message with `newSeconds` of sound. */
  async took(client: CodexRewindClient, threadId: string, newSeconds: number): Promise<void> {
    const before = this.holds(threadId, 0);
    const written = await this.sound(client, threadId);
    if (written !== null) this.sent = { threadId, seconds: Math.max(before + newSeconds, written) };
  }

  private holds(threadId: string, written: number): number {
    return this.sent?.threadId === threadId ? Math.max(this.sent.seconds, written) : written;
  }

  /** The chat in a new thread, or null when it can take `newSeconds` more as it is. */
  async writeOut(
    chat: OldRecordingsChat,
    keepSeconds: number,
    newSeconds = 0,
  ): Promise<SwappedThread | null> {
    const { client, threadId } = chat;
    const seconds = await this.sound(client, threadId);
    if (seconds === null) return null;
    this.sent = { threadId, seconds: seconds + newSeconds };
    if (seconds + newSeconds <= this.swapAbove) return null;
    const next = await swapOldRecordings({
      client,
      threadId,
      items: await readModelItems(client, threadId),
      keepSeconds: Math.max(0, Math.min(keepSeconds, this.swapAbove - newSeconds)),
      ...(await chat.details()),
    });
    if (next) this.sent = { threadId: next.threadId, seconds: next.seconds + newSeconds };
    return next;
  }
}

/** Said in the chat, before the message that was about to go out. */
export function writtenOutNotice({ swapped, seconds }: WrittenOutRecordings): string {
  if (seconds === 0)
    return "The recordings so far are text for the model now. It still hears new ones.";
  const which = swapped === 1 ? "The oldest recording is" : `The ${swapped} oldest recordings are`;
  const whole = Math.max(1, Math.round(seconds));
  const short = `${whole} ${whole === 1 ? "second" : "seconds"}`;
  const kept = whole < 60 ? short : formatMinutes(Math.round(seconds / 60));
  return `${which} text for the model now. It still hears the newest ${kept}.`;
}
