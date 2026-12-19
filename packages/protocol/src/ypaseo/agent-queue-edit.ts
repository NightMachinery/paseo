/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). A person edits a queued message in place: whether it
 * may share a turn with the other batchable messages, or where it waits. Hosts that take it
 * advertise `features.agentQueueEdit`.
 */
import { z } from "zod";

export const AgentQueueEditSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("batchable"), batchable: z.boolean() }),
  z.object({
    kind: z.literal("move"),
    direction: z.enum(["up", "down"]),
    /** `message`: the message alone (inside its batch when it has one); `turn`: its whole batch. */
    scope: z.enum(["message", "turn"]),
  }),
]);
export type AgentQueueEdit = z.infer<typeof AgentQueueEditSchema>;

export const AgentQueueEditRefusalSchema = z.enum(["not_found", "already_dispatching", "at_edge"]);
export type AgentQueueEditRefusal = z.infer<typeof AgentQueueEditRefusalSchema>;

export const AgentQueueEditRequestMessageSchema = z.object({
  type: z.literal("agent.queue.edit.request"),
  agentId: z.string(),
  messageId: z.string(),
  edit: AgentQueueEditSchema,
  requestId: z.string(),
});

export const AgentQueueEditResponseMessageSchema = z.object({
  type: z.literal("agent.queue.edit.response"),
  payload: z.object({
    requestId: z.string(),
    agentId: z.string(),
    messageId: z.string(),
    edited: z.boolean(),
    reason: AgentQueueEditRefusalSchema.nullable(),
    error: z.string().nullable(),
  }),
});

/** The words a client shows when the host refused an edit. */
export function describeAgentQueueEditRefusal(reason: AgentQueueEditRefusal): string {
  switch (reason) {
    case "already_dispatching":
      return "The message is already being sent.";
    case "at_edge":
      return "The message cannot move further that way.";
    case "not_found":
      return "The message is no longer in the queue.";
  }
}
