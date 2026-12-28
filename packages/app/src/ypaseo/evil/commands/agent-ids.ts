// YPaseo fork: see YPASEO.md. The rows of the pickers that insert an agent's id: the main agents
// (insert-agent-id) and the desk's unfinished nodes (insert-agent-id-from-desk), each most recent
// first, and "@@" has both in one list. Pure: insert-agent-id.web.ts and agent-mention/ read the
// stores and the desk, and do the inserting.
import type { DeskNode } from "@getpaseo/protocol/ypaseo/desk-nodes";
import { resolveAgentLabel } from "@/agent-presentation";
import type { Agent } from "@/stores/session-store";
import { formatCompactTimeAgo } from "@/utils/time";
import type { PlaceEntry } from "./picker-order";

export type AgentRow = Omit<PlaceEntry, "run"> & {
  agentId: string;
  /** Seconds since it was last active. */
  age: number;
  /** The name of its workspace, unless the row's label is that. */
  workspace: string | null;
  /** `detail` without the workspace, for a list that shows that on a line of its own. */
  brief: string;
  /** The paths of the desk nodes the agent holds, the newest first (mentionRows). */
  desk?: readonly string[];
};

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
    | "cwd"
  >;
  serverId: string;
  workspace: string | null;
  project: { name: string; path: string } | null;
  /** The host's name when the app knows several hosts. */
  host: string | null;
  /** The host cannot be reached, so the agent's status is not known. */
  disconnected?: boolean;
}

const CURRENT = "this agent";
const QUIET = "quiet";

const STATUS_LABELS = {
  needs_input: "needs input",
  running: "running",
  failed: "failed",
  disconnected: "disconnected",
} as const;

function status(bucket: keyof typeof STATUS_LABELS, label: string = STATUS_LABELS[bucket]) {
  return { bucket, label };
}

function agentStatus({ agent, disconnected }: KnownAgent): PlaceEntry["status"] {
  if (disconnected) return status("disconnected");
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

/** Below the home directory, whose name would match every agent. */
function belowHome(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?:\/|$)/, "");
}

function baseName(path: string): string {
  return belowHome(path).split("/").findLast(Boolean) ?? "";
}

function foldersOf({ agent, project }: KnownAgent): string[] {
  return present([project?.name, belowHome(project?.path ?? ""), belowHome(agent.cwd)]);
}

/** The project's name, unless the row says it already. */
function projectName({ agent, project }: KnownAgent, said: readonly (string | null)[]) {
  const name = project?.name ?? baseName(agent.cwd);
  return said.some((text) => text?.toLowerCase().includes(name.toLowerCase())) ? null : name;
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
    .map((entry, order) => {
      const { agent, serverId, workspace, host } = entry;
      const current = agent.id === currentAgentId;
      const title = resolveAgentLabel(agent.title);
      const label = title ?? workspace ?? agent.id;
      const otherWorkspace = workspace === label ? null : workspace;
      const details = (named: string | null) =>
        joined([
          current ? CURRENT : null,
          formatCompactTimeAgo(agent.lastActivityAt, now),
          projectName(entry, [title, workspace]),
          named,
          host,
          agent.id.slice(0, 8),
        ]);
      return {
        kind: "place",
        place: "agent",
        key: `agent:${serverId}:${agent.id}`,
        id: agent.id,
        agentId: agent.id,
        label,
        workspace: otherWorkspace,
        brief: details(null),
        aliases: present([workspace, agent.provider, agent.model, host]),
        folders: foldersOf(entry),
        order,
        age: (now.getTime() - agent.lastActivityAt.getTime()) / 1000,
        current,
        detail: details(otherWorkspace),
        status: agentStatus(entry),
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
      const detail = joined([
        current ? CURRENT : null,
        node.age,
        title,
        node.host,
        node.agentId.slice(0, 8),
      ]);
      return {
        kind: "place",
        place: "desk",
        key: `desk:${node.path}:${node.agentId}`,
        id: node.agentId,
        agentId: node.agentId,
        label: node.path,
        workspace: entry?.workspace ?? null,
        brief: detail,
        aliases: present([title, entry?.workspace, node.host]),
        folders: entry ? foldersOf(entry) : [],
        order,
        age: ageSeconds(node.age),
        current,
        detail,
        status: nodeStatus(node.state),
      };
    });
}

/**
 * The nodes several hosts sent, each once. A host knows its own nodes best (no `host`), so its
 * answer wins over what another desk copied from it. `host` names it when there are several.
 */
export function mergeDeskNodes(
  answers: readonly { host: string | null; nodes: readonly DeskNode[] }[],
): DeskNode[] {
  const own = answers.flatMap(({ host, nodes }) =>
    nodes.filter((node) => !node.host).map((node) => Object.assign({}, node, { host })),
  );
  const seen = new Set(own.map((node) => node.path));
  const copied = answers
    .flatMap(({ nodes }) => nodes)
    .filter((node) => {
      if (!node.host || seen.has(node.path)) return false;
      seen.add(node.path);
      return true;
    });
  const unique = new Map(
    [...own, ...copied].map((node) => [`${node.path}:${node.agentId}`, node] as const),
  );
  return [...unique.values()];
}

/**
 * The rows of "@@": the main agents and the desk's nodes, one row for each agent. An agent that
 * holds nodes is found by them too; a node whose agent is not listed (another agent started it, or
 * the app does not know it) gets a row of its own.
 */
export function mentionRows(
  known: readonly KnownAgent[],
  nodes: readonly DeskNode[],
  currentAgentId: string | null,
  now: Date = new Date(),
): AgentRow[] {
  const agents = mainAgentRows(known, currentAgentId, now);
  const held = new Map<string, AgentRow[]>();
  for (const row of deskNodeRows(nodes, known, currentAgentId)) {
    held.set(row.agentId, [...(held.get(row.agentId) ?? []), row]);
  }
  const withDesk = (row: AgentRow, own: readonly AgentRow[]): AgentRow => {
    const desk = own.map((node) => node.label);
    // The desk calls a working agent's node active; only what waits on the user adds something.
    const waiting = own.find((node) => node.status?.bucket === "needs_input")?.status ?? null;
    return { ...row, desk, aliases: [...row.aliases, ...desk], status: row.status ?? waiting };
  };
  const listed = agents.map((row) => {
    const own = held.get(row.agentId);
    held.delete(row.agentId);
    return own ? withDesk(row, own) : row;
  });
  const others = [...held.values()].map((own) => withDesk(own[0], own));
  return [...listed, ...others]
    .sort((a, b) => a.age - b.age)
    .map((row, order) => Object.assign(row, { order }));
}

/** The id as it goes in at the caret: a space first when it would touch the word before it. */
export function spacedId(before: string, id: string): string {
  return /[\p{L}\p{N}.,;:!?)\]}]$/u.test(before) ? ` ${id}` : id;
}
