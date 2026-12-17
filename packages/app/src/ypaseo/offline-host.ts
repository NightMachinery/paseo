import type { HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import {
  selectAgentLoadingWait,
  selectAgentTimelineState,
  useSessionStore,
  type SessionState,
} from "@/stores/session-store";

/**
 * Whether an agent pane is waiting on a host that is not online for something only the host can
 * give. The local cache has already been read and holds no history (or no agent) to show, so a
 * loading spinner would wait until the host comes back, possibly forever. The pane shows the
 * host-unavailable state instead. A cached transcript, or one synced earlier, stays on screen.
 */
export function isAgentWaitingOnUnavailableHost(input: {
  connectionStatus: HostRuntimeConnectionStatus;
  session: SessionState | undefined;
  agentId: string | undefined;
}): boolean {
  const { connectionStatus, session, agentId } = input;
  if (!agentId || !session || connectionStatus === "online") return false;
  if (selectAgentTimelineState(session, agentId).status !== "cold") return false;
  return selectAgentLoadingWait(session, agentId).source === "host";
}

export function useAgentWaitingOnUnavailableHost(input: {
  serverId: string | undefined;
  agentId: string | undefined;
  connectionStatus: HostRuntimeConnectionStatus;
}): boolean {
  const { serverId, agentId, connectionStatus } = input;
  return useSessionStore((state) =>
    isAgentWaitingOnUnavailableHost({
      connectionStatus,
      session: serverId ? state.sessions[serverId] : undefined,
      agentId,
    }),
  );
}
