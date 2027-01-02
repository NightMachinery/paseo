// YPaseo fork: see YPASEO.md. Every agent the app knows, on every host.
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import type { KnownAgent } from "@/ypaseo/evil/commands/agent-ids";

export function knownAgents(): KnownAgent[] {
  const hosts = getHostRuntimeStore().getHosts();
  const labels = new Map(hosts.map((host) => [host.serverId, host.label]));
  return Object.entries(useSessionStore.getState().sessions).flatMap(([serverId, session]) =>
    session
      ? [...session.agents.values()].map((agent) => {
          const workspace = agent.workspaceId ? session.workspaces.get(agent.workspaceId) : null;
          return {
            agent,
            serverId,
            disconnected: session.hostDisconnected,
            workspace: workspace ? (workspace.title ?? workspace.name) : null,
            project:
              workspace?.projectRootPath && workspace.projectDisplayName
                ? {
                    name: workspace.projectCustomName ?? workspace.projectDisplayName,
                    path: workspace.projectRootPath,
                  }
                : null,
            host: hosts.length > 1 ? (labels.get(serverId) ?? null) : null,
          };
        })
      : [],
  );
}
