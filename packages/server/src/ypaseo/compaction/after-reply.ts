// YPaseo fork: see YPASEO.md (compaction limits). The softer number: compact a chat that has grown
// past it once its reply is over, rather than wherever it happens to be when it runs full.
import type { Logger } from "pino";

/** Time for the reader to answer, and for whoever started the agent to put it away. */
const REST_MS = 60_000;
/** What is left after a compaction can still be past the number. Then only real growth counts. */
const REGROWTH = 1.5;

export interface RestingAgent {
  usedTokens: number | undefined;
  /** Idle, with nothing it still has to do or be asked. */
  resting: boolean;
}

export interface AfterReplyEvent {
  /** `stopped`: the turn failed or was canceled. `work_ended`: no background work is left. */
  type: "started" | "reply_ended" | "stopped" | "work_ended" | "removed";
  agentId: string;
}

export function createAfterReplyCompaction(deps: {
  look(agentId: string): RestingAgent | null;
  limit(agentId: string): Promise<number | undefined>;
  /** Resolves false when a prompt came first. */
  compact(agentId: string): Promise<boolean>;
  logger: Logger;
  restMs?: number;
}) {
  const timers = new Map<string, NodeJS.Timeout>();
  /** Agents whose last turn ended with a reply that has not been looked at yet. */
  const ended = new Set<string>();
  const compacting = new Set<string>();
  const floors = new Map<string, number>();

  function stop(agentId: string): void {
    clearTimeout(timers.get(agentId));
    timers.delete(agentId);
  }

  function rest(agentId: string): void {
    stop(agentId);
    const timer = setTimeout(() => {
      timers.delete(agentId);
      void check(agentId).catch((error) =>
        deps.logger.warn({ err: error, agentId }, "Could not compact after a reply"),
      );
    }, deps.restMs ?? REST_MS);
    timer.unref?.();
    timers.set(agentId, timer);
  }

  function due(agentId: string, limit: number): boolean {
    const agent = deps.look(agentId);
    if (!agent?.resting || !ended.has(agentId) || agent.usedTokens === undefined) return false;
    return agent.usedTokens > Math.max(limit, (floors.get(agentId) ?? 0) * REGROWTH);
  }

  async function check(agentId: string): Promise<void> {
    const limit = await deps.limit(agentId);
    // Looked at last, so that nothing can have started since.
    if (limit === undefined || !due(agentId, limit)) return;
    ended.delete(agentId);
    compacting.add(agentId);
    const before = deps.look(agentId)?.usedTokens;
    // If this one fails, the size stays, and only growth brings the next try.
    if (before !== undefined) floors.set(agentId, before);
    if (!(await deps.compact(agentId))) compacting.delete(agentId);
  }

  return {
    handle(event: AfterReplyEvent): void {
      const { agentId } = event;
      switch (event.type) {
        case "started":
          stop(agentId);
          if (!compacting.has(agentId)) ended.delete(agentId);
          return;
        case "reply_ended": {
          if (compacting.delete(agentId)) {
            const after = deps.look(agentId)?.usedTokens;
            if (after !== undefined) floors.set(agentId, after);
            return;
          }
          ended.add(agentId);
          rest(agentId);
          return;
        }
        case "stopped":
          compacting.delete(agentId);
          return;
        case "work_ended":
          if (ended.has(agentId)) rest(agentId);
          return;
        case "removed":
          stop(agentId);
          ended.delete(agentId);
          compacting.delete(agentId);
          floors.delete(agentId);
      }
    },
    close(): void {
      for (const agentId of timers.keys()) stop(agentId);
    },
  };
}
