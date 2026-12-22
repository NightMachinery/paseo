import type { UploadedImage } from "@getpaseo/protocol/agent-types";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AgentAttachmentSchema, type AgentAttachment } from "@getpaseo/protocol/messages";
import type { AgentTimelineItem } from "../server/agent/agent-sdk-types.js";
import {
  agentPromptSourceSchema,
  projectedMessageIds,
  type AgentPromptSource,
} from "../server/agent/agent-messages/envelope.js";
import {
  MAX_AGENT_QUEUE_DEPTH,
  type EnqueueStoreInput,
  type PersistedQueuedMessage,
} from "../server/agent/agent-messages/store.js";
import { enqueueInTransaction } from "../server/agent/agent-messages/internal/sqlite-store.js";
import type { WriteSql } from "../server/database/index.js";

interface Message {
  id: string;
  source: AgentPromptSource;
  text: string;
  attachments: AgentAttachment[];
}

// Only a single direct message owns all of the prompt's media. Batched messages
// take their own original attachments from the delivery queue before dispatch ends.
export function retainDirectMedia(items: AgentTimelineItem[], media?: readonly UploadedImage[]) {
  const [item] = items;
  if (
    items.length !== 1 ||
    item?.type !== "tool_call" ||
    item.detail.type !== "plain_text" ||
    !media?.length
  )
    return;
  const attachments = media.map(({ id, path, fileName, mimeType, size }) => ({
    type: "uploaded_file",
    role: mimeType.startsWith("audio/") ? "audio" : "image",
    id,
    path,
    fileName,
    mimeType,
    size,
  }));
  item.metadata = {
    ...item.metadata,
    rewindContent: { text: item.detail.text ?? "", attachments },
  };
}

const contentSchema = z.object({ text: z.string(), attachments: z.array(AgentAttachmentSchema) });
const legacyEvents = {
  agent_finished: "finished",
  agent_errored: "errored",
  agent_needs_permission: "permission-required",
  agent_closed: "closed",
} as const;

export function markedSender(
  item: Extract<AgentTimelineItem, { type: "tool_call" }>,
): AgentPromptSource | undefined {
  if (item.detail.type !== "plain_text") return;
  if (item.callId.startsWith("paseo-agent-message:")) {
    if (item.agentMessage) {
      const { sender, event } = item.agentMessage;
      const identity = { agentId: sender.id, serverId: sender.serverId, title: sender.title };
      return event === "message"
        ? { kind: "agent-message", ...identity }
        : { kind: "agent-notification", ...identity, event };
    }
    const source = agentPromptSourceSchema.safeParse(item.metadata?.notificationSource);
    if (source.success && source.data.kind === "agent-notification") return source.data;
    // Old projections kept only a display label. Never use a title to address a real agent.
    for (const [name, event] of Object.entries(legacyEvents)) {
      if (item.name === name && item.detail.label)
        return { kind: "agent-notification", agentId: "unknown", title: item.detail.label, event };
    }
  }
  if (
    item.callId.startsWith("paseo-change-request:") &&
    item.name === "change_request_update" &&
    item.detail.label
  )
    return { kind: "change-request-update", url: item.detail.label };
  if (item.callId.startsWith("paseo-system:") && item.name === "heartbeat") {
    // Only a marked fire has this daemon-written header. Old markers lack a schedule id.
    const scheduleId =
      typeof item.metadata?.scheduleId === "string"
        ? item.metadata.scheduleId
        : /^Schedule(?: ".*")? fired \(id=([^,]+), run=[^)]+\)\./.exec(item.detail.text ?? "")?.[1];
    return { kind: "schedule", scheduleId };
  }
}

export function keptMessages(rows: readonly { item: AgentTimelineItem }[]): Message[] {
  const messages: Message[] = [];
  const schedules = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const item = rows[i]!.item;
    if (item.type !== "tool_call" || item.detail.type !== "plain_text") continue;
    const source = markedSender(item);
    const [id] = projectedMessageIds(item);
    if (!source || !id) continue;
    if (source.kind === "schedule" && source.scheduleId) {
      if (schedules.has(source.scheduleId)) continue;
      schedules.add(source.scheduleId);
    }
    const content = contentSchema.safeParse(item.metadata?.rewindContent);
    messages.push({
      id,
      source,
      ...(content.success ? content.data : { text: item.detail.text ?? "", attachments: [] }),
    });
  }
  return messages.toReversed();
}

export function copyId(rewindId: string, originalId: string) {
  return createHash("sha256")
    .update(JSON.stringify([rewindId, originalId]))
    .digest("hex");
}

export function planCopies(
  recipientId: string,
  rewindId: string,
  messages: Message[],
  queue: readonly { id: string; held: boolean }[],
) {
  const enqueuedAt = new Date().toISOString();
  const held = queue.every((item) => item.held);
  const dropped = Math.max(0, messages.length + queue.length - MAX_AGENT_QUEUE_DEPTH);
  const copies: EnqueueStoreInput[] = messages.slice(dropped).map((message) => ({
    source: message.source,
    text: message.text,
    attachments: message.attachments,
    id: copyId(rewindId, message.id),
    recipientId,
    enqueuedAt,
    held,
    batchable: true,
    unarchive: false,
    clearPendingPermissions: false,
    urgency: null,
    insertBeforeId: queue[0]?.id,
  }));
  return { copies, dropped };
}

export function overflowWarning(
  count: number,
): Extract<AgentTimelineItem, { type: "notification" }> {
  return {
    type: "notification",
    level: "warning",
    message: `The queue was full. Rewind left out ${count} older ${count === 1 ? "message" : "messages"} from agents and automations.`,
  };
}

// Timeline and queue use the same daemon database. Crash recovery sees either the open
// intent or the retirement with its entire queue change, never an intermediate state.
export function saveCopies(
  sql: WriteSql,
  recipientId: string,
  rewindId: string,
  rows: readonly { item: AgentTimelineItem }[],
) {
  const queue = sql
    .all<{ id_json: string; held: number }>(
      "SELECT id_json,held FROM agent_message_queue_items WHERE recipient_id=? ORDER BY seq",
      recipientId,
    )
    .map((row) => ({ id: JSON.parse(row.id_json) as string, held: Boolean(row.held) }));
  const { copies, dropped } = planCopies(recipientId, rewindId, keptMessages(rows), queue);
  const inserted: PersistedQueuedMessage[] = [];
  for (const message of copies) {
    const result = enqueueInTransaction({ sql, message });
    if (result.status !== "inserted" && result.status !== "duplicate")
      throw new Error("Cannot save rewind messages");
    inserted.push(result.record);
  }
  return { inserted, dropped };
}

export function removeCopies(sql: WriteSql, recipientId: string, ids: readonly string[]) {
  for (const id of ids)
    sql.run(
      "DELETE FROM agent_message_queue_items WHERE recipient_id=? AND id_json=?",
      recipientId,
      JSON.stringify(id),
    );
}
