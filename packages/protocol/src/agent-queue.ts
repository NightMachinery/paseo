import type { AgentQueueSummary, QueuedAgentMessagePayload } from "./messages.js";
import { saidInMessage } from "./ypaseo/voice-text.js"; // YPaseo fork: see YPASEO.md (voice messages).
// YPaseo fork: see YPASEO.md (queue-batch-ui).
import { planEntryOfQueueItem, planQueueDelivery } from "./ypaseo/agent-queue-plan.js";

export function queuedMessageFirstLine(text: string): string {
  return text.split(/[\n\r\u2028\u2029]/, 1)[0] ?? "";
}

export function summarizeAgentQueue(queue: {
  held: boolean;
  items: readonly QueuedAgentMessagePayload[];
}): AgentQueueSummary {
  // YPaseo fork: see YPASEO.md (queue-batch-ui). Rows come in delivery order: the plan's turns.
  const plan = planQueueDelivery(queue.items, planEntryOfQueueItem);
  const turns = new Map<string, { turn: number; turnSize: number }>();
  plan.forEach((turn, index) => {
    for (const item of turn) turns.set(item.id, { turn: index + 1, turnSize: turn.length });
  });
  return {
    held: queue.held,
    items: plan.flat().map((item, index) => {
      const held = item.state === "queued" && queue.held && item.held;
      return {
        position: index + 1,
        messageId: item.id,
        state: held ? "held" : item.state,
        source: item.sender,
        firstLine: queuedMessageFirstLine(saidInMessage(item.text, item.attachments)),
        batchable: item.batchable ?? false,
        turn: turns.get(item.id)?.turn,
        turnSize: turns.get(item.id)?.turnSize,
      };
    }),
  };
}
