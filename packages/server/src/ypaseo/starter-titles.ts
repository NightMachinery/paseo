// YPaseo fork: see YPASEO.md. A chat started from an item of a workspace starter, and its workspace,
// are called what the item is called, and later what the starter's program calls the chat. A title
// that somebody else gave stays (docs/ypaseo-workspace-starters.md).
import type { SessionInboundMessage } from "@getpaseo/protocol/messages";
import type { Logger } from "pino";
import { z } from "zod";
import type { AgentManager } from "../server/agent/agent-manager.js";
import type { AgentStorage } from "../server/agent/agent-storage.js";
import type { WorkspaceRegistry } from "../server/workspace-registry.js";
import { startersOf } from "./workspace-starters.js";

type CreateRequest = Extract<SessionInboundMessage, { type: "workspace.create.request" }>;

/** Kept in the chat's metadata, so it survives a restart. */
const KEY = "ypaseo.starter";
const givenSchema = z.object({
  /** The starter's id. */
  starter: z.string(),
  /** The titles the host gave. Null once somebody chose another one. */
  workspace: z.string().nullable(),
  chat: z.string().nullable(),
});
type Given = z.infer<typeof givenSchema>;

function readGiven(metadata: Record<string, unknown> | undefined): Given | null {
  return givenSchema.safeParse(metadata?.[KEY]).data ?? null;
}

/** Titles the new workspace after the chosen item. Any other request comes back as it is. */
export async function nameAfterStarterItem(
  request: CreateRequest,
  paseoHome: string,
  logger: Logger,
): Promise<CreateRequest> {
  const { agent, source } = request;
  if (source.kind !== "directory" || !agent?.initialPrompt) return request;
  if (request.title?.trim() || agent.config.title?.trim()) return request;
  const item = await startersOf(paseoHome, logger).findItem({
    cwd: agent.config.cwd,
    prompt: agent.initialPrompt,
  });
  if (!item) return request;
  const { starter, title } = item;
  const given: Given = { starter, workspace: title, chat: title };
  return { ...request, title, agent: { ...agent, metadata: { ...agent.metadata, [KEY]: given } } };
}

/** The first title of a chat started from an item. */
export function starterChatTitle(metadata: Record<string, unknown> | undefined): string | null {
  return readGiven(metadata)?.chat ?? null;
}

const TURN_ENDS = new Set(["turn_completed", "turn_failed", "turn_canceled"]);

/** After each turn of such a chat, asks the starter's program for its name. */
export function followStarterTitles({
  agents,
  storage,
  workspaces,
  publishWorkspaces,
  paseoHome,
  logger,
}: {
  agents: Pick<AgentManager, "subscribe" | "getAgent" | "setTitle" | "setMetadata">;
  storage: Pick<AgentStorage, "get">;
  workspaces: Pick<WorkspaceRegistry, "get" | "update">;
  publishWorkspaces: (workspaceIds: string[]) => Promise<void>;
  paseoHome: string;
  logger: Logger;
}): void {
  /** The last run of each chat. The next one waits for it. */
  const runs = new Map<string, Promise<void>>();

  /** Both return the title the host is known for afterwards. */
  async function retitleWorkspace(id: string, from: string | null, to: string) {
    if (from === null || (await workspaces.get(id))?.title !== from) return null;
    if (from === to) return from;
    await workspaces.update(id, (current) =>
      current.title === from
        ? { ...current, title: to, updatedAt: new Date().toISOString() }
        : current,
    );
    await publishWorkspaces([id]);
    return to;
  }
  async function retitleChat(id: string, from: string | null, to: string) {
    if (from === null || (await storage.get(id))?.title !== from) return null;
    if (from !== to) await agents.setTitle(id, to);
    return to;
  }

  async function follow(agentId: string): Promise<void> {
    const agent = agents.getAgent(agentId);
    const given = readGiven(agent?.metadata);
    if (!agent?.workspaceId || !given || (given.workspace === null && given.chat === null)) return;
    const title = await startersOf(paseoHome, logger).askTitle(given.starter, agentId);
    if (!title) return;
    const workspace = await retitleWorkspace(agent.workspaceId, given.workspace, title);
    const chat = await retitleChat(agentId, given.chat, title);
    if (workspace === given.workspace && chat === given.chat) return;
    await agents.setMetadata(agentId, { [KEY]: { starter: given.starter, workspace, chat } });
  }

  agents.subscribe(
    (event) => {
      if (event.type !== "agent_stream" || !TURN_ENDS.has(event.event.type)) return;
      const { agentId } = event;
      if (!readGiven(agents.getAgent(agentId)?.metadata)) return;
      const run = (runs.get(agentId) ?? Promise.resolve())
        .then(() => follow(agentId))
        .catch((err) => logger.warn({ err, agentId }, "Could not follow the name of a chat"))
        .finally(() => {
          if (runs.get(agentId) === run) runs.delete(agentId);
        });
      runs.set(agentId, run);
    },
    { replayState: false },
  );
}
