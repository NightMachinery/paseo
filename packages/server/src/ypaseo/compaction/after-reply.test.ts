// YPaseo fork: see YPASEO.md (compaction limits).
import pino from "pino";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type AfterReplyEvent, createAfterReplyCompaction } from "./after-reply.js";

const id = "agent-1";
let agent: { usedTokens: number | undefined; resting: boolean } | null;
let limit: number | undefined;
let accepts: boolean;
let compactions: number;
let service: ReturnType<typeof createAfterReplyCompaction>;
const tell = (type: AfterReplyEvent["type"]) => service.handle({ type, agentId: id });
const minute = () => vi.advanceTimersByTimeAsync(60_000);

/** A turn that leaves this many tokens, and the rest after it. */
async function reply(usedTokens: number): Promise<void> {
  tell("started");
  agent = { usedTokens, resting: true };
  tell("reply_ended");
  await minute();
}

beforeEach(() => {
  vi.useFakeTimers();
  agent = { usedTokens: 210_000, resting: true };
  limit = 200_000;
  accepts = true;
  compactions = 0;
  service = createAfterReplyCompaction({
    look: () => agent,
    limit: async () => limit,
    compact: async () => {
      compactions += 1;
      return accepts;
    },
    logger: pino({ level: "silent" }),
  });
});
afterEach(() => {
  service.close();
  vi.useRealTimers();
});

test("compacts a chat past the number, a minute after its reply", async () => {
  tell("reply_ended");
  await vi.advanceTimersByTimeAsync(59_000);
  expect(compactions).toBe(0);
  await vi.advanceTimersByTimeAsync(1000);
  expect(compactions).toBe(1);
});

test("leaves a chat below the number, and one without a number", async () => {
  await reply(199_000);
  limit = undefined;
  await reply(900_000);
  expect(compactions).toBe(0);
});

test("a prompt within the minute comes first", async () => {
  tell("reply_ended");
  await vi.advanceTimersByTimeAsync(30_000);
  tell("started");
  await minute();
  expect(compactions).toBe(0);
});

test("waits for background work, and starts over when it ends", async () => {
  agent = { usedTokens: 210_000, resting: false };
  tell("reply_ended");
  await minute();
  expect(compactions).toBe(0);
  agent = { usedTokens: 210_000, resting: true };
  tell("work_ended");
  await minute();
  expect(compactions).toBe(1);
});

test("does not compact again and again when much is left", async () => {
  await reply(210_000);
  expect(compactions).toBe(1);
  // The compaction's own turn.
  tell("started");
  agent = { usedTokens: 190_000, resting: true };
  tell("reply_ended");
  await minute();
  await reply(205_000);
  await reply(284_000);
  expect(compactions).toBe(1);
  await reply(286_000);
  expect(compactions).toBe(2);
});

test("a compaction that was stopped counts as none, and the next reply is a reply", async () => {
  await reply(210_000);
  tell("started");
  tell("stopped");
  expect(compactions).toBe(1);
  await reply(320_000);
  expect(compactions).toBe(2);
});

test("a prompt that was faster ends the attempt", async () => {
  accepts = false;
  await reply(210_000);
  accepts = true;
  await reply(330_000);
  expect(compactions).toBe(2);
});

test("does nothing for a turn that failed or an agent that is gone", async () => {
  tell("stopped");
  await minute();
  tell("reply_ended");
  tell("removed");
  await minute();
  tell("reply_ended");
  agent = null;
  await minute();
  expect(compactions).toBe(0);
});
