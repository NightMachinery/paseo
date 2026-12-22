// YPaseo fork: see YPASEO.md (message delivery).
import { z } from "zod";
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  AGENT_SEND_BEHAVIORS,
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
};
export function creationDelivery(
  provider: string,
  input: {
    agentSendBehavior?: (typeof AGENT_SEND_BEHAVIORS)[number];
    instantDelivery?: (typeof INSTANT_DELIVERY_CHOICES)[number];
    settings?: { features?: Record<string, unknown> };
  },
) {
  if (input.instantDelivery && provider !== "codex")
    throw new PaseoToolInputError("Instant delivery requires a Codex agent.");
  const labels: Record<string, string> = {};
  if (input.agentSendBehavior) labels[AGENT_SEND_BEHAVIOR_LABEL] = input.agentSendBehavior;
  return {
    labels,
    providerOptions:
      input.instantDelivery && input.instantDelivery !== "default"
        ? { ...input.settings?.features, instant_delivery: input.instantDelivery === "on" }
        : input.settings?.features,
  };
}
