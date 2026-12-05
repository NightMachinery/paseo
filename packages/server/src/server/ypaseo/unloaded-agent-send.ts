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

/** The agent's error when loading it for a message it was sent failed. */
export function describeUnloadedSendFailure(text: string, error: unknown): string {
  const preview = text.length > 80 ? `${text.slice(0, 80)}…` : text;
  const reason = error instanceof Error ? error.message : String(error);
  return `Message not delivered: "${preview}". The agent could not be loaded: ${reason}`;
}

/**
 * After the answer: load the agent (and give an untitled agent its provisional title). A failed
 * load is reported on the agent, so the person learns of it wherever they look at the agent.
 */
export function loadAfterAnswer(input: {
  agentId: string;
  text: string;
  load: () => Promise<void>;
  report: (agentId: string, error: string) => Promise<void>;
  logger: Logger;
}): void {
  const { agentId, text, load, report, logger } = input;
  void load().catch((error: unknown) =>
    report(agentId, describeUnloadedSendFailure(text, error)).catch((reportError: unknown) =>
      logger.error(
        { err: reportError, agentId },
        "Failed to report an agent that could not be loaded",
      ),
    ),
  );
}
