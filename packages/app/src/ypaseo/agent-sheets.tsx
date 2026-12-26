// YPaseo fork: see YPASEO.md (message delivery, chat display).
import { closeAgentSheet, useAgentSheetTarget } from "./agent-sheet-target";
import { ChatDisplaySheet } from "./chat-display";
import { DeliverySheet } from "./message-delivery";

export function AgentSheets({ serverId, focused }: { serverId: string; focused: boolean }) {
  const target = useAgentSheetTarget((s) => s.target);
  if (!focused || !target || target.serverId !== serverId) return null;
  const Sheet = target.kind === "chat-display" ? ChatDisplaySheet : DeliverySheet;
  return (
    <Sheet
      serverId={serverId}
      agentId={target.agentId}
      onClose={closeAgentSheet}
      key={target.agentId}
    />
  );
}
