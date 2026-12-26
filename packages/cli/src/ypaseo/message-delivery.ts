// YPaseo fork: see YPASEO.md (message delivery, chat display).
import { Option } from "commander";
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  AGENT_SEND_BEHAVIORS,
  CHAT_DISPLAY_CHOICES,
  CHAT_DISPLAY_LABEL,
  INSTANT_DELIVERY_CHOICES,
  type ChatDisplayChoice,
} from "@getpaseo/protocol/agent-labels";

export interface DeliveryOptions {
  agentSendBehavior?: (typeof AGENT_SEND_BEHAVIORS)[number];
  instantDelivery?: (typeof INSTANT_DELIVERY_CHOICES)[number];
  chatDisplay?: ChatDisplayChoice;
}

export function chatDisplayOption() {
  return new Option(
    "--chat-display <display>",
    "How much of the agent's work its chat shows; default follows each app's setting",
  ).choices([...CHAT_DISPLAY_CHOICES]);
}

/** The options that are kept as labels. */
export function choiceLabels(options: DeliveryOptions): Record<string, string> {
  return {
    ...(options.agentSendBehavior
      ? { [AGENT_SEND_BEHAVIOR_LABEL]: options.agentSendBehavior }
      : {}),
    ...(options.chatDisplay ? { [CHAT_DISPLAY_LABEL]: options.chatDisplay } : {}),
  };
}

export function behaviorOption() {
  return new Option(
    "--agent-send-behavior <behavior>",
    "Default for messages received from agents",
  ).choices([...AGENT_SEND_BEHAVIORS]);
}
export function instantOption() {
  return new Option(
    "--instant-delivery <value>",
    "Read steers during commands (Codex only)",
  ).choices([...INSTANT_DELIVERY_CHOICES]);
}

export function checkDelivery(options: DeliveryOptions, provider: string, supported: unknown) {
  if (!options.instantDelivery && !options.agentSendBehavior) return;
  if (!supported) throw new Error("Update the host to set message delivery.");
  if (options.instantDelivery && provider !== "codex")
    throw new Error("Instant delivery requires a Codex agent.");
}
