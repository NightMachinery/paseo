// YPaseo fork: see YPASEO.md. The agent-desk nodes whose work is not finished, each with the Paseo
// agent that holds it, for the insert-agent-id-from-desk picker. `agent-desk show` prints megabytes
// (every slot and task), so Electron main reads it and hands the renderer only what a row shows.
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

export const DESK_NODES_COMMAND_NAME = "ypaseo_desk_nodes";

const DESK_ARGS = ["show", "--unfocused", "--format", "json"] as const;
const TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;
const AGENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINISHED = "finished";

export interface DeskNode {
  /** project/run/role, as the desk shows it. */
  path: string;
  /** The desk's word for it: "waiting on you", "active" or "quiet". */
  state: string;
  /** Since the node's last event, as the desk prints it ("42m"). */
  age: string;
  /** The desk's name for the machine the node is on, or null for this one. */
  host: string | null;
  agentId: string;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function asList(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(asObject) : [];
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asAgentId(value: unknown): string | null {
  const id = asText(value);
  return AGENT_ID_PATTERN.test(id) ? id.toLowerCase() : null;
}

/**
 * The agent holding a node. The desk names it only for nodes on its own machine; for a node synced
 * from another one, it is the agent that wrote the node's newest slot, note or task.
 */
function holderOf(node: Json): string | null {
  const holder = asAgentId(node.paseo);
  if (holder) return holder;
  let newest: { at: number; id: string } | null = null;
  for (const item of [...asList(node.slots), ...asList(node.notes), ...asList(node.tasks)]) {
    const event = asObject(item.event);
    const id = asAgentId(asObject(asObject(event.meta).from).paseo);
    const at = Date.parse(asText(event.ts));
    if (id && Number.isFinite(at) && (!newest || at > newest.at)) {
      newest = { at, id };
    }
  }
  return newest?.id ?? null;
}

/** The unfinished nodes with an agent, in the desk's order, from `agent-desk show --format json`. */
export function parseDeskNodes(output: string): DeskNode[] {
  const nodes: DeskNode[] = [];
  const visit = (node: Json): void => {
    const nodePath = asText(node.path);
    const state = asText(node.state);
    const agentId = nodePath && state !== FINISHED ? holderOf(node) : null;
    if (agentId) {
      const host = asText(node.host) || null;
      nodes.push({ path: nodePath, state, age: asText(node.age), host, agentId });
    }
    asList(node.children).forEach(visit);
  };
  asList(asObject(JSON.parse(output)).runs).forEach(visit);
  return nodes;
}

type RunDesk = (command: string, args: readonly string[]) => Promise<string>;

function runDesk(command: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      { encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(stdout);
      },
    );
  });
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Reads the desk with the first agent-desk found: on PATH, else where `go install` puts it. */
export async function readDeskNodes(
  run: RunDesk = runDesk,
  homeDirectory: string = os.homedir(),
): Promise<DeskNode[]> {
  for (const command of ["agent-desk", path.join(homeDirectory, "go", "bin", "agent-desk")]) {
    try {
      return parseDeskNodes(await run(command, DESK_ARGS));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  throw new Error("agent-desk is not installed on this machine.");
}

export function createDeskNodesCommandHandlers(): Record<string, DesktopCommandHandler> {
  return { [DESK_NODES_COMMAND_NAME]: () => readDeskNodes() };
}
