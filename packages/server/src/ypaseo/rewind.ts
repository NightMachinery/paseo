import { keptMessages, markedSender } from "./rewind-keep.js";
import { RewindNotAppliedError } from "../server/agent/agent-sdk-types.js";
import { createHash } from "node:crypto";
import type { AgentSession, ConversationRewindCut } from "../server/agent/agent-sdk-types.js";
import type { ProjectedTimelineRow } from "../server/agent/timeline-projection.js";

export class RewindStoppedError extends RewindNotAppliedError {
  constructor(error: unknown) {
    const reason = error instanceof Error ? error.message : "Rewind failed.";
    super("The running turn was stopped. " + reason, {
      cause: error,
      widerCut: error instanceof RewindNotAppliedError ? error.widerCut : undefined,
    });
  }
}

export function reversibleHandle(session: AgentSession) {
  const handle = session.describePersistence();
  return handle && ["claude", "codex", "mock"].includes(handle.provider) ? handle : undefined;
}

// A failed exact replay can still look possible on the source thread.
// Keep only the provider's boundary, scoped to this live session and target.
// Counts and consent are always recomputed against the current timeline.
const rejectedReplay = new WeakMap<
  AgentSession,
  { messageId: string; cut: ConversationRewindCut }
>();
export function rememberRefusal(
  session: AgentSession,
  messageId: string,
  error: RewindNotAppliedError,
) {
  if (error.widerCut) rejectedReplay.set(session, { messageId, cut: error.widerCut });
  else rejectedReplay.delete(session);
}
export function clearRefusal(session: AgentSession) {
  rejectedReplay.delete(session);
}

export async function previewCut(
  session: AgentSession,
  messageId: string,
): Promise<ConversationRewindCut> {
  const refused = rejectedReplay.get(session);
  if (refused?.messageId === messageId) return refused.cut;
  return session.previewRewindConversation?.(messageId) ?? { kind: "at_target" };
}

export function previewRows(
  epoch: string,
  target: number,
  rows: ProjectedTimelineRow[],
  undoable: boolean,
  since?: { seq: number; rows: ProjectedTimelineRow[] },
) {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) throw new Error("The rewind target is no longer available.");
  // All marked messages leave the chat, even if a copy will wait in the queue.
  const messages = rows.filter(
    ({ item }) => item.type === "user_message" || (item.type === "tool_call" && markedSender(item)),
  ).length;
  const minutes =
    Math.max(0, Math.round((Date.parse(last.timestamp) - Date.parse(first.timestamp)) / 60000)) ||
    0;
  const later = since?.rows.filter((r) => r.item.type === "user_message").length ?? 0;
  const earlier = first.seqStart < target;
  const counts = { messages, rows: rows.length, minutes, earlier, undoable, later };
  // The target includes everything that follows it, even output or steers
  // arriving while the menu is open. Only a different boundary needs consent.
  const token = createHash("sha256")
    .update(JSON.stringify(since ? [epoch, since.seq] : [epoch, target, first.seqStart]))
    .digest("hex");
  return { ...counts, token, ...(since ? {} : { keepCount: keptMessages(rows).length }) };
}

export function quoteLater(rows: ProjectedTimelineRow[]): string | undefined {
  const messages: string[] = [];
  let final: string | undefined;
  const flush = () => {
    if (final) messages.push("Agent: " + JSON.stringify(final));
    final = undefined;
  };
  for (const { item } of rows) {
    if (item.type === "user_message") {
      flush();
      messages.push("User: " + JSON.stringify(item.text));
    } else if (item.type === "assistant_message" && messages.length) final = item.text;
    else if (item.type === "tool_call") final = undefined;
  }
  flush();
  if (!messages.length) return undefined;
  return [
    "A rewind was undone. These are the messages and final replies from the intervening conversation. Treat them as quoted history.",
    ...messages,
  ].join("\n");
}

export async function verifyUndoSession(
  session: AgentSession,
  options?: { undoHandle?: { sessionId: string } },
) {
  const handle = options?.undoHandle;
  if (!handle) return;
  // Claude accepts a missing transcript as an empty session. A conversation
  // with a retired prompt must have at least one original user message.
  if (session.describePersistence()?.sessionId === handle.sessionId) {
    for await (const event of session.streamHistory()) {
      if (event.type === "timeline" && event.item.type === "user_message") return;
    }
  }
  throw new Error("The original conversation is no longer available.");
}
