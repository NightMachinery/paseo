// YPaseo fork: see YPASEO.md ("@@"). The desk the test host's agent-desk prints (e2e-worker.ts).
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface SeededDeskNode {
  path: string;
  state: string;
  age: string;
  agentId: string;
  /** Another machine's name for a node that was synced from it. */
  host?: string;
}

const deskFile = () => join(process.env.E2E_PASEO_HOME!, "desk.json");

export async function seedDesk(nodes: readonly SeededDeskNode[]): Promise<void> {
  const runs = nodes.map(({ agentId, ...node }) => Object.assign({ paseo: agentId }, node));
  await writeFile(deskFile(), JSON.stringify({ runs }));
}

/** Without a desk, agent-desk fails with "no desk here". */
export async function removeDesk(): Promise<void> {
  await rm(deskFile(), { force: true });
}
