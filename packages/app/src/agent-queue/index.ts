import { useActivatedStore } from "@/sync";
import { createAgentQueueModel, type AgentQueueModel, type AgentQueueSnapshot } from "./model";

export type { AgentQueueModel, AgentQueueSnapshot } from "./model";
export { optimisticEnqueueAgentMessage } from "./overlays";

/** Observes one agent's queue while the caller is mounted in a visible panel. */
export function useAgentQueue(
  serverId: string,
  agentId: string,
  // YPaseo fork: see YPASEO.md. A new chat's composer has no agent yet, so no queue to observe.
  options?: { enabled: boolean },
): { model: AgentQueueModel; queue: AgentQueueSnapshot } {
  const { store, snapshot } = useActivatedStore(
    JSON.stringify([serverId, agentId]),
    (active) => createAgentQueueModel({ serverId, agentId, initialActive: active }),
    options,
  );
  return { model: store, queue: snapshot };
}
