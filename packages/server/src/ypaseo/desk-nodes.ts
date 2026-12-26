// YPaseo fork: see YPASEO.md ("@@"). The agent-desk nodes whose work is not finished, each with the
// Paseo agent that holds it, for the lists that insert an agent's id. `agent-desk show` prints
// megabytes (every slot and task), so the host reads it and sends an app only what a row shows.
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { DeskNode } from "@getpaseo/protocol/ypaseo/desk-nodes";

const DESK_ARGS = ["show", "--unfocused", "--format", "json"] as const;
const TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;
const AGENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINISHED = "finished";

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
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout);
          return;
        }
        // Node's own message holds the whole command line; the desk's last words say more.
        const said = stderr.trim().split("\n").at(-1)?.trim();
        reject(said && !isMissing(error) ? new Error(said) : error);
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

let reading: Promise<DeskNode[]> | null = null;

/** Answers an app. Apps that ask at the same time share one reading of the desk. */
export async function listDeskNodesRequest({
  requestId,
}: {
  requestId: string;
}): Promise<SessionOutboundMessage> {
  reading ??= readDeskNodes().finally(() => {
    reading = null;
  });
  const { nodes, error } = await reading.then(
    (found) => ({ nodes: found, error: null }),
    (failure: unknown) => ({
      nodes: [],
      error: failure instanceof Error ? failure.message : String(failure),
    }),
  );
  return { type: "desk.nodes.list.response", payload: { requestId, nodes, error } };
}
