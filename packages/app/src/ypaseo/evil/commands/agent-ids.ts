// YPaseo fork: see YPASEO.md. The rows of the pickers that insert an agent's id: the main agents
// (insert-agent-id) and the desk's unfinished nodes (insert-agent-id-from-desk), each most recent
// first. Pure: insert-agent-id.web.ts reads the stores and the desk, and does the inserting.
import { resolveAgentLabel } from "@/agent-presentation";
import type { Agent } from "@/stores/session-store";
import { formatCompactTimeAgo } from "@/utils/time";
import type { PlaceEntry } from "./picker-order";

export type AgentRow = Omit<PlaceEntry, "run"> & { agentId: string };

export interface KnownAgent {
  agent: Pick<
    Agent,
    | "id"
    | "title"
    | "provider"
    | "model"
    | "status"
    | "pendingPermissions"
    | "lastActivityAt"
    | "archivedAt"
    | "background"
    | "parentAgentId"
  >;
  serverId: string;
  workspace: string | null;
  /** The host's name when the app knows several hosts. */
  host: string | null;
}

/** A node as Electron main sends it (packages/desktop/src/ypaseo-desk-nodes.ts). */
export interface DeskNode {
  path: string;
  state: string;
  age: string;
  host: string | null;
  agentId: string;
}

const CURRENT = "this agent";
const QUIET = "quiet";

const STATUS_LABELS = {
  needs_input: "needs input",
  running: "running",
  failed: "failed",
} as const;

function status(bucket: keyof typeof STATUS_LABELS, label: string = STATUS_LABELS[bucket]) {
  return { bucket, label };
}

function agentStatus(agent: KnownAgent["agent"]): PlaceEntry["status"] {
  if (agent.pendingPermissions.length > 0) return status("needs_input");
  if (agent.status === "running") return status("running");
  return agent.status === "error" ? status("failed") : null;
}

function joined(parts: readonly (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(" · ");
}

function present(parts: readonly (string | null | undefined)[]): string[] {
  return parts.filter((part): part is string => Boolean(part));
}

/** Every agent nobody else started, not archived, the most recently active first. */
export function mainAgentRows(
  known: readonly KnownAgent[],
  currentAgentId: string | null,
  now: Date = new Date(),
): AgentRow[] {
  return known
    .filter(({ agent }) => !agent.parentAgentId && !agent.archivedAt && !agent.background)
    .sort((a, b) => b.agent.lastActivityAt.getTime() - a.agent.lastActivityAt.getTime())
    .map(({ agent, serverId, workspace, host }, order) => {
      const current = agent.id === currentAgentId;
      const title = resolveAgentLabel(agent.title);
      return {
        kind: "place",
        place: "agent",
        key: `agent:${serverId}:${agent.id}`,
        id: agent.id,
        agentId: agent.id,
        label: title ?? workspace ?? agent.id,
        aliases: present([workspace, agent.provider, agent.model, host]),
        order,
        current,
        detail: joined([
          current ? CURRENT : null,
          formatCompactTimeAgo(agent.lastActivityAt, now),
          workspace === title ? null : workspace,
          host,
          agent.id.slice(0, 8),
        ]),
        status: agentStatus(agent),
      };
    });
}

const AGE_SECONDS: Readonly<Record<string, number>> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
  w: 604_800,
};

/** The seconds in an age as the desk prints it ("42m"); an unknown form counts as oldest. */
function ageSeconds(age: string): number {
  const parts = /^(\d+)([smhdw])$/.exec(age);
  return parts ? Number(parts[1]) * AGE_SECONDS[parts[2]] : Number.MAX_SAFE_INTEGER;
}

function nodeStatus(state: string): PlaceEntry["status"] {
  if (state === QUIET) return null;
  return status(state === "active" ? "running" : "needs_input", state);
}

/**
 * The desk's unfinished nodes, the one with the newest event first. The desk calls a node quiet
 * whenever its agent is idle, so quiet ones are listed too, unless their agent is gone from Paseo.
 */
export function deskNodeRows(
  nodes: readonly DeskNode[],
  known: readonly KnownAgent[],
  currentAgentId: string | null,
): AgentRow[] {
  const agents = new Map(known.map((entry) => [entry.agent.id, entry]));
  return nodes
    .filter(({ agentId, state }) => {
      const agent = agents.get(agentId)?.agent;
      return agent ? !agent.archivedAt : state !== QUIET;
    })
    .sort((a, b) => ageSeconds(a.age) - ageSeconds(b.age))
    .map((node, order) => {
      const entry = agents.get(node.agentId);
      const title = resolveAgentLabel(entry?.agent.title);
      const current = node.agentId === currentAgentId;
      return {
        kind: "place",
        place: "desk",
        key: `desk:${node.path}`,
        id: node.agentId,
        agentId: node.agentId,
        label: node.path,
        aliases: present([title, entry?.workspace, node.host]),
        order,
        current,
        detail: joined([
          current ? CURRENT : null,
          node.age,
          title,
          node.host,
          node.agentId.slice(0, 8),
        ]),
        status: nodeStatus(node.state),
      };
    });
}

/** The id as it goes in at the caret: a space first when it would touch the word before it. */
export function spacedId(before: string, id: string): string {
  return /[\p{L}\p{N}.,;:!?)\]}]$/u.test(before) ? ` ${id}` : id;
}
