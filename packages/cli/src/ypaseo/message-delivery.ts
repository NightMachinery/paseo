// YPaseo fork: see YPASEO.md (message delivery).
import { Option } from "commander";
import { AGENT_SEND_BEHAVIORS, INSTANT_DELIVERY_CHOICES } from "@getpaseo/protocol/agent-labels";

export interface DeliveryOptions {
  agentSendBehavior?: (typeof AGENT_SEND_BEHAVIORS)[number];
  instantDelivery?: (typeof INSTANT_DELIVERY_CHOICES)[number];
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
