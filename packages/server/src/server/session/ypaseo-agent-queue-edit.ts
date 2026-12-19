/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). Applies `agent.queue.edit.request`: a person sets
 * whether a queued message may share a turn, or moves it (or its batch) in the delivery plan.
 */
import type { SessionInboundMessage, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { AgentMessageDelivery } from "../agent/agent-messages/index.js";

type EditRequest = Extract<SessionInboundMessage, { type: "agent.queue.edit.request" }>;

export async function handleAgentQueueEditRequest(input: {
  msg: EditRequest;
  agentMessages: Pick<AgentMessageDelivery, "setBatchable" | "move">;
  /** Throws when the agent is not one this client may see. */
  assertVisible: (agentId: string) => Promise<void>;
  /** Push the queue to subscribers before the answer, so the client sees the edit with it. */
  flush: (agentId: string) => Promise<void>;
  emit: (message: SessionOutboundMessage) => void;
  describeError: (error: unknown) => string;
}): Promise<void> {
  const { msg, agentMessages } = input;
  const { requestId, agentId, messageId, edit } = msg;
  const answer = (fields: { edited: boolean; reason: EditOutcomeReason; error: string | null }) =>
    input.emit({
      type: "agent.queue.edit.response",
      payload: { requestId, agentId, messageId, ...fields },
    });
  try {
    await input.assertVisible(agentId);
    const outcome =
      edit.kind === "batchable"
        ? await agentMessages.setBatchable(agentId, messageId, edit.batchable)
        : await agentMessages.move(agentId, messageId, edit.direction, edit.scope);
    if (outcome === "edited") {
      await input.flush(agentId);
      answer({ edited: true, reason: null, error: null });
      return;
    }
    answer({ edited: false, reason: outcome, error: null });
  } catch (error) {
    answer({ edited: false, reason: null, error: input.describeError(error) });
  }
}

type EditOutcomeReason = Extract<
  SessionOutboundMessage,
  { type: "agent.queue.edit.response" }
>["payload"]["reason"];
