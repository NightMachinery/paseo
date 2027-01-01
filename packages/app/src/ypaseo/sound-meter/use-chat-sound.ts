// YPaseo fork: see YPASEO.md (old recordings). How much sound a Codex chat's model holds. Codex
// allows that beside the chat's tokens; no other program takes recordings.
import {
  formatMinutes,
  type HearLast,
  resolveHearLast,
  soundLimitSeconds,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { useSessionStore } from "@/stores/session-store";

export interface ChatSound {
  /** Share of what fits, in percent. */
  percentage: number;
  amount: string;
  /** What happens once it is full. */
  whenFull: string;
}

const clock = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

function whatHappens(keep: HearLast): string {
  if (keep === "all") return "Then Codex drops the oldest.";
  if (keep === 0) return "Then all but your last message become text.";
  return `Then all but the last ${formatMinutes(keep)} become text.`;
}

export function chatSound(seconds: number | undefined, keep: HearLast): ChatSound | null {
  if (!seconds) return null;
  const limit = soundLimitSeconds(keep);
  const used = Math.min(seconds, limit);
  return {
    percentage: (used / limit) * 100,
    amount: `Recordings: ${clock(used)} of ${clock(limit)} min, ${clock(limit - used)} left`,
    whenFull: whatHappens(keep),
  };
}

export function useChatSound(serverId: string, agentId: string): ChatSound | null {
  const seconds = useSessionStore(
    (state) => state.sessions[serverId]?.agents.get(agentId)?.lastUsage?.audioSeconds,
  );
  const keep = useSessionStore((state) => {
    const session = state.sessions[serverId];
    const agent = session?.agents.get(agentId);
    const workspace = agent?.workspaceId ? session?.workspaces.get(agent.workspaceId) : undefined;
    return resolveHearLast(agent?.labels, workspace?.metadata);
  });
  return chatSound(seconds, keep);
}
