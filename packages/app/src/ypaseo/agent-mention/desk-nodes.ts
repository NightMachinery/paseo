// YPaseo fork: see YPASEO.md ("@@"). agent-desk's unfinished nodes, from every connected host that
// can read a desk. The desks of several machines sync, so one node can come from more than one.
import type { DeskNode } from "@getpaseo/protocol/ypaseo/desk-nodes";
import { useFetchQuery } from "@/data/query";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import { mergeDeskNodes } from "@/ypaseo/evil/commands/agent-ids";

function deskHosts() {
  const store = getHostRuntimeStore();
  return store.getHosts().flatMap(({ serverId, label }) => {
    const snapshot = store.getSnapshot(serverId);
    const client = snapshot?.client;
    if (!client || !isHostRuntimeConnected(snapshot)) return [];
    return client.getLastServerInfoMessage()?.features?.deskNodes ? [{ label, client }] : [];
  });
}

export function canReadDesk(): boolean {
  return deskHosts().length > 0;
}

/** Fails only when no host could read its desk. */
export async function fetchDeskNodes(): Promise<DeskNode[]> {
  const several = getHostRuntimeStore().getHosts().length > 1;
  const answers = await Promise.all(
    deskHosts().map(async ({ label, client }) => {
      const { nodes, error } = await client.listDeskNodes().catch((failure: unknown) => ({
        nodes: [],
        error: failure instanceof Error ? failure.message : String(failure),
      }));
      return { host: several ? label : null, nodes, error };
    }),
  );
  const error = answers.find((answer) => answer.error)?.error;
  if (error && answers.every((answer) => answer.error)) throw new Error(error);
  return mergeDeskNodes(answers);
}

const NONE: DeskNode[] = [];

/** The nodes, read again each time it turns on; those of the last time show meanwhile. */
export function useDeskNodes(enabled: boolean): readonly DeskNode[] {
  const { data } = useFetchQuery({
    queryKey: ["ypaseo", "desk-nodes"],
    queryFn: fetchDeskNodes,
    enabled,
    dataShape: "list",
    staleTimeMs: 0,
    // A host without a desk fails each time, and the agents are listed without it.
    retry: false,
  });
  return (enabled && data) || NONE;
}
