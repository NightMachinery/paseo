// YPaseo fork: see YPASEO.md (message delivery, chat display, compaction limits).
import { type AgentSheetKind, closeAgentSheet, useAgentSheetTarget } from "./agent-sheet-target";
import { ChatDisplaySheet } from "./chat-display";
import { CompactionSheet } from "./compaction/agent-sheet";
import { FollowReplySheet } from "./follow-reply/sheet";
import { DeliverySheet } from "./message-delivery";

const SHEETS = {
  "message-delivery": DeliverySheet,
  "chat-display": ChatDisplaySheet,
  "follow-reply": FollowReplySheet,
  compaction: CompactionSheet,
} satisfies Record<AgentSheetKind, unknown>;

export function AgentSheets({ serverId, focused }: { serverId: string; focused: boolean }) {
  const target = useAgentSheetTarget((s) => s.target);
  if (!focused || !target || target.serverId !== serverId) return null;
  const Sheet = SHEETS[target.kind];
  return (
    <Sheet
      serverId={serverId}
      agentId={target.agentId}
      onClose={closeAgentSheet}
      key={target.agentId}
    />
  );
}
