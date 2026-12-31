// YPaseo fork: see YPASEO.md (compaction limits). Which workspace's sheet is open.
import { create } from "zustand";
import { useSessionStore } from "@/stores/session-store";

/** Whether a host takes compaction limits, so older hosts are not offered them. */
export function useCompactionSupported(serverId: string | null | undefined): boolean {
  return useSessionStore(
    (s) => !!serverId && !!s.sessions[serverId]?.serverInfo?.features?.compactionLimits,
  );
}

export interface WorkspaceCompactionTarget {
  serverId: string;
  workspaceId: string;
}

export const useWorkspaceCompactionTarget = create<{ target: WorkspaceCompactionTarget | null }>(
  () => ({ target: null }),
);
export const openWorkspaceCompaction = (target: WorkspaceCompactionTarget) =>
  useWorkspaceCompactionTarget.setState({ target });
export const closeWorkspaceCompaction = () =>
  useWorkspaceCompactionTarget.setState({ target: null });
