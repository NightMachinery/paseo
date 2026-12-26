// YPaseo fork: see YPASEO.md (message delivery, chat display). Which agent's sheet is open.
import { useMemo } from "react";
import { create } from "zustand";
import { useSessionStore } from "@/stores/session-store";

export type AgentSheetKind = "message-delivery" | "chat-display";
export interface AgentSheetTarget {
  kind: AgentSheetKind;
  serverId: string;
  agentId: string;
}

export const useAgentSheetTarget = create<{ target: AgentSheetTarget | null }>(() => ({
  target: null,
}));
export const closeAgentSheet = () => useAgentSheetTarget.setState({ target: null });

/** A sheet of one agent's own settings, as its tab's menu and the command center list it. */
export interface AgentSheetEntry {
  kind: AgentSheetKind;
  label: string;
  keywords: string[];
  open: (agentId: string) => void;
}

const NONE: readonly AgentSheetEntry[] = [];

export function useAgentSheets(serverId: string | null): readonly AgentSheetEntry[] {
  const hasDelivery = useSessionStore(
    (s) => !!serverId && !!s.sessions[serverId]?.serverInfo?.features?.messageDelivery,
  );
  return useMemo(() => {
    if (!serverId) return NONE;
    const entry = (kind: AgentSheetKind, label: string, keywords: string[]): AgentSheetEntry => ({
      kind,
      label,
      keywords: ["agent", ...keywords],
      open: (agentId) => useAgentSheetTarget.setState({ target: { kind, serverId, agentId } }),
    });
    return [
      ...(hasDelivery
        ? [entry("message-delivery", "Message delivery", ["messages", "instant", "steer"])]
        : []),
      entry("chat-display", "Chat display", ["collapse", "fold", "turns", "tool calls", "full"]),
    ];
  }, [hasDelivery, serverId]);
}
