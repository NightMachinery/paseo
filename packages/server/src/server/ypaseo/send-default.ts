// YPaseo fork: see YPASEO.md (message delivery).
import { getAgentSendBehavior, type AgentLabelSource } from "@getpaseo/protocol/agent-labels";
// YPaseo fork: see YPASEO.md ("An agent's default send behaviour is a daemon setting").
import type { AgentMessageBehavior } from "../agent/agent-messages/guidance.js";

/** What an agent's send that names no behaviour does: `agents.defaultSendBehavior`. */
export type AgentSendDefault = AgentMessageBehavior;

export const AGENT_SEND_DEFAULTS: readonly AgentSendDefault[] = ["queue", "steer", "interrupt"];

interface WarnLogger {
  info(...args: unknown[]): void;
  warn?(...args: unknown[]): void;
}

function isAgentSendDefault(value: unknown): value is AgentSendDefault {
  return AGENT_SEND_DEFAULTS.includes(value as AgentSendDefault);
}

/**
 * Reads `agents.defaultSendBehavior` from a persisted config. Unset is `queue`. Any other value is
 * `queue` too, with one warning per distinct bad value so a misconfigured daemon does not log on
 * every send.
 */
export function createAgentSendDefaultReader(
  logger: () => WarnLogger | undefined,
): (persisted: { agents?: { defaultSendBehavior?: unknown } }) => AgentSendDefault {
  let warnedValue: string | undefined;
  return (persisted) => {
    const value = persisted.agents?.defaultSendBehavior;
    if (value === undefined || isAgentSendDefault(value)) return value ?? "queue";
    const shown = JSON.stringify(value);
    if (warnedValue !== shown) {
      warnedValue = shown;
      const message = `[Config] agents.defaultSendBehavior must be "queue", "steer" or "interrupt"; got ${shown}. Using "queue".`;
      const log = logger();
      if (log?.warn) log.warn(message);
      else console.warn(message);
    }
    return "queue";
  };
}

/** An explicit behaviour wins, then the recipient, then the daemon setting, then `queue`. */
export function resolveAgentSendBehavior(
  requested: AgentSendDefault | undefined,
  configured: (() => AgentSendDefault) | undefined,
  labels?: AgentLabelSource["labels"],
): AgentSendDefault {
  return requested ?? getAgentSendBehavior(labels) ?? configured?.() ?? "queue";
}
