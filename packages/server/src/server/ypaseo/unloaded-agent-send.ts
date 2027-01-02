import type { Logger } from "pino";
import type { AgentActiveTurnBehavior } from "@getpaseo/protocol/messages";
import type { AgentMessageBehavior } from "../agent/agent-messages/guidance.js";

/**
 * YPaseo fork: see YPASEO.md ("Requests to an unloaded agent do not wait for its history
 * replay"). Loading an agent resumes its provider session, which for a long session replays its
 * whole history. A person's send to an agent that is not loaded is therefore saved in the agent's
 * message queue and answered at once; the queue loads the agent when it delivers the message.
 */
export function sendsBeforeLoad(input: {
  /** The send comes from another agent, which upstream already answers before the load. */
  fromAgent: boolean;
  loaded: boolean;
  /** A retry of a message the queue already holds stays with the queue. */
  alreadyQueued: boolean;
}): boolean {
  if (input.fromAgent) return false;
  return !input.loaded || input.alreadyQueued;
}

/**
 * How the queue takes a person's send before the load: a steer or an interrupt still starts a turn
 * at once on the idle agent, ahead of messages a Stop held. Undefined when the send is not taken
 * before the load, or was sent with queue.
 */
export function beforeLoadBehavior(
  beforeLoad: boolean,
  requested: AgentActiveTurnBehavior | undefined,
): AgentMessageBehavior | undefined {
  if (!beforeLoad || requested === "queue") return undefined;
  return requested === "steer" ? "steer" : "interrupt";
}

interface PersonMessage {
  sourceAgentId?: string;
  batchable?: boolean;
  activeTurnBehavior?: AgentActiveTurnBehavior;
}

/** A deliberately batchable steer goes through the queue so its riders are selected there. */
export function isUrgentBatch(msg: PersonMessage): boolean {
  return !msg.sourceAgentId && msg.batchable === true && msg.activeTurnBehavior !== "queue";
}

/** Whether the queue takes the message, rather than a turn being started or steered directly. */
export function goesThroughQueue(
  msg: PersonMessage,
  { urgentBatch, beforeLoad }: { urgentBatch: boolean; beforeLoad: boolean },
): boolean {
  if (msg.sourceAgentId || msg.activeTurnBehavior === "queue") return true;
  return urgentBatch || beforeLoad;
}

/** `batchable` as the sender stated it; left out when unstated, so request fingerprints agree. */
export function statedBatchable(msg: PersonMessage): { batchable?: boolean } {
  return msg.batchable === undefined ? {} : { batchable: msg.batchable };
}

/** How the queue treats a person's message that goes through it. */
export function personQueueBehavior({
  beforeLoad,
  urgentBatch,
  requested,
}: {
  beforeLoad: boolean;
  urgentBatch: boolean;
  requested: AgentActiveTurnBehavior | undefined;
}): AgentMessageBehavior {
  const unloaded = beforeLoadBehavior(beforeLoad, requested);
  if (unloaded) return unloaded;
  return urgentBatch ? (requested ?? "interrupt") : "queue";
}

/**
 * The agent's error when a failed start held messages in its queue (the agent could not be loaded,
 * or its turn could not start). The messages stay queued, so a preview is enough.
 */
export function describeHeldMessages(
  messages: readonly { text: string }[],
  error: unknown,
): string {
  const text = messages[0]?.text ?? "";
  const preview = text.length > 80 ? `${text.slice(0, 80)}…` : text;
  const more = messages.length > 1 ? ` and ${messages.length - 1} more` : "";
  const reason = error instanceof Error ? error.message : String(error);
  return (
    `Message held in the agent's queue: "${preview}"${more}. It could not be delivered: ${reason}. ` +
    "Run `paseo agent queue resume`, use Send now, or send the next prompt to release it."
  );
}

/**
 * After the answer: load the agent (and give an untitled agent its provisional title). A failed
 * load is only logged here: the queue holds the message and reports it on the agent, also when the
 * failure comes after a daemon restart.
 */
export function loadAfterAnswer(input: {
  agentId: string;
  load: () => Promise<void>;
  logger: Logger;
}): void {
  const { agentId, load, logger } = input;
  void load().catch((error: unknown) =>
    logger.warn({ err: error, agentId }, "An agent sent a message could not be loaded"),
  );
}
