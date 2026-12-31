// YPaseo fork: see YPASEO.md (compaction limits). Connects the numbers to the daemon.
import type { Logger } from "pino";
import type { AgentManager, AgentManagerEvent } from "../../server/agent/agent-manager.js";
import type { AgentStorage } from "../../server/agent/agent-storage.js";
import { AgentTurnBusyError, sendPreparedPromptToAgent } from "../../server/agent/agent-prompt.js";
import type { WorkspaceRegistry } from "../../server/workspace-registry.js";
import { type AfterReplyEvent, createAfterReplyCompaction } from "./after-reply.js";
import { COMPACT_PROMPT } from "./agents.js";

const TURN_EVENTS: Record<string, AfterReplyEvent["type"] | undefined> = {
  turn_started: "started",
  turn_completed: "reply_ended",
  turn_failed: "stopped",
  turn_canceled: "stopped",
};

function afterReplyEvent(event: AgentManagerEvent): AfterReplyEvent | null {
  if (event.type === "agent_removed") return { type: "removed", agentId: event.agentId };
  if (event.type === "background_work")
    return event.items.length === 0 ? { type: "work_ended", agentId: event.agentId } : null;
  if (event.type !== "agent_stream") return null;
  const type = TURN_EVENTS[event.event.type];
  return type ? { type, agentId: event.agentId } : null;
}

export function connectCompactionLimits(deps: {
  agents: AgentManager;
  storage: AgentStorage;
  workspaces: Pick<WorkspaceRegistry, "get">;
  hasMessages(agentId: string): boolean;
  logger: Logger;
  restMs?: number;
}): () => void {
  const { agents, logger } = deps;
  agents.compaction.workspaceMetadata = async (workspaceId) =>
    (await deps.workspaces.get(workspaceId))?.metadata;

  const afterReply = createAfterReplyCompaction({
    logger,
    ...(deps.restMs === undefined ? {} : { restMs: deps.restMs }),
    look(agentId) {
      const agent = agents.getAgent(agentId);
      if (!agent?.session || agent.internal) return null;
      return {
        usedTokens: agent.lastUsage?.contextWindowUsedTokens,
        resting:
          agent.lifecycle === "idle" &&
          !agents.hasInFlightRun(agentId) &&
          agent.pendingPermissions.size === 0 &&
          agents.listAgentBackgroundWork(agentId).length === 0 &&
          !agents.hasPendingWakeup(agentId) &&
          !deps.hasMessages(agentId),
      };
    },
    async limit(agentId) {
      const agent = agents.getAgent(agentId);
      return agent ? (await agents.compaction.resolve("afterReply", agent)).tokens : undefined;
    },
    async compact(agentId) {
      logger.info({ agentId }, "Compacting a chat after its reply");
      try {
        await agents.runQuietly(agentId, () =>
          sendPreparedPromptToAgent({
            agentManager: agents,
            agentStorage: deps.storage,
            agentId,
            prompt: COMPACT_PROMPT,
            idleOnly: true,
            unarchive: false,
            logger,
          }),
        );
        return true;
      } catch (error) {
        if (error instanceof AgentTurnBusyError) return false;
        throw error;
      }
    },
  });
  const unsubscribe = agents.subscribe(
    (event) => {
      const known = afterReplyEvent(event);
      if (known) afterReply.handle(known);
    },
    { replayState: false },
  );
  return () => {
    unsubscribe();
    afterReply.close();
  };
}
