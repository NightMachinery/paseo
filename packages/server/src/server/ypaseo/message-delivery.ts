// YPaseo fork: see YPASEO.md (message delivery, chat display). The choices kept with one agent, as
// the MCP tools take them.
import { z } from "zod";
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  AGENT_SEND_BEHAVIORS,
  CHAT_DISPLAY_CHOICES,
  CHAT_DISPLAY_LABEL,
  INSTANT_DELIVERY_CHOICES,
} from "@getpaseo/protocol/agent-labels";
import { PaseoToolInputError } from "../agent/tools/types.js";

export const deliveryFields = {
  agentSendBehavior: z
    .enum(AGENT_SEND_BEHAVIORS)
    .optional()
    .describe("Default behavior for messages this agent receives from other agents."),
  instantDelivery: z
    .enum(INSTANT_DELIVERY_CHOICES)
    .optional()
    .describe(
      "Codex only. Read all steers immediately, even during commands. May cut off an answer.",
    ),
  chatDisplay: z
    .enum(CHAT_DISPLAY_CHOICES)
    .optional()
    .describe(
      "How much of this agent's work its chat shows the user: everything (full), tool calls grouped (collapseToolCalls), or only the last message of each turn (collapseTurns). default follows the user's app setting.",
    ),
};

interface LabelChoices {
  agentSendBehavior?: (typeof AGENT_SEND_BEHAVIORS)[number];
  chatDisplay?: (typeof CHAT_DISPLAY_CHOICES)[number];
}

/** The choices that are kept as labels. */
export function choiceLabels({ agentSendBehavior, chatDisplay }: LabelChoices) {
  return {
    ...(agentSendBehavior ? { [AGENT_SEND_BEHAVIOR_LABEL]: agentSendBehavior } : {}),
    ...(chatDisplay ? { [CHAT_DISPLAY_LABEL]: chatDisplay } : {}),
  };
}

export function creationDelivery(
  provider: string,
  input: LabelChoices & {
    instantDelivery?: (typeof INSTANT_DELIVERY_CHOICES)[number];
    settings?: { features?: Record<string, unknown> };
  },
) {
  if (input.instantDelivery && provider !== "codex")
    throw new PaseoToolInputError("Instant delivery requires a Codex agent.");
  return {
    labels: choiceLabels(input),
    providerOptions:
      input.instantDelivery && input.instantDelivery !== "default"
        ? { ...input.settings?.features, instant_delivery: input.instantDelivery === "on" }
        : input.settings?.features,
  };
}
