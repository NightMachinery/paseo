/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * Runs the message outbox against the app's hosts and timelines, once for the whole app.
 */
import { useEffect } from "react";
import { createMessageSubmissionWriter } from "@/composer/submission/writer";
import {
  captureStagedProviderSwitch,
  settleStagedProviderSwitch,
} from "@/composer/provider-switch";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { normalizeAgentSnapshot } from "@/utils/agent-snapshots";
import { startMessageOutboxRunner, type OutboxRunnerHost } from "./runner";

function createAppOutboxRunnerHost(): OutboxRunnerHost {
  const runtime = getHostRuntimeStore();
  return {
    getOnlineClient: (serverId) => {
      const snapshot = runtime.getSnapshot(serverId);
      return isHostRuntimeConnected(snapshot) ? (snapshot?.client ?? null) : null;
    },
    subscribeConnections: (listener) => runtime.subscribeAll(listener),
    createSubmission: (serverId) => createMessageSubmissionWriter(serverId),
    getTimelineItems: (serverId, agentId) => {
      const session = useSessionStore.getState().sessions[serverId];
      return [session?.agentStreamTail.get(agentId), session?.agentStreamHead.get(agentId)];
    },
    subscribeTimelines: (listener) => useSessionStore.subscribe(listener),
    onProviderSwitchCommitted: (entry, agent) => {
      if (agent) {
        runtime.tryAcceptAgentSnapshot(
          entry.serverId,
          normalizeAgentSnapshot(agent, entry.serverId),
        );
      }
      if (entry.providerSwitch) {
        const captured = captureStagedProviderSwitch(entry.serverId, entry.agentId);
        if (
          captured &&
          JSON.stringify(captured.snapshot) === JSON.stringify(entry.providerSwitch)
        ) {
          settleStagedProviderSwitch(entry.serverId, entry.agentId, captured);
        }
      }
    },
    onProviderSwitchQueued: (entry) => {
      if (entry.providerSwitch) {
        const captured = captureStagedProviderSwitch(entry.serverId, entry.agentId);
        if (
          captured &&
          JSON.stringify(captured.snapshot) === JSON.stringify(entry.providerSwitch)
        ) {
          settleStagedProviderSwitch(entry.serverId, entry.agentId, captured);
        }
      }
    },
  };
}

/** Mount once, at the app root. */
export function useMessageOutboxRunner(): void {
  useEffect(() => {
    const runner = startMessageOutboxRunner(createAppOutboxRunnerHost());
    return () => runner.stop();
  }, []);
}
