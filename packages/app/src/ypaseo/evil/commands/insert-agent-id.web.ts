// YPaseo fork: see YPASEO.md. Two pickers that put an agent's id into the composer at the caret:
// - insert-agent-id: the agents nobody else started, most recently active first;
// - insert-agent-id-from-desk: agent-desk's unfinished nodes; inserts the id of the node's agent.
// RET inserts and closes; S-RET inserts and keeps the picker open for another. The mode stays what
// it was, as with a paste (engine/normal-paste.web.ts). Only the desktop app can read the desk.
import { getDesktopHost } from "@/desktop/host";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { getEvilAppState } from "../engine/app-state";
import { focusedTabIn } from "../engine/focus.web";
import { composerForText, insertAtCaret } from "../engine/normal-paste.web";
import { closePalette, fillPalette, openPalette } from "../engine/palette.web";
import { showEvilFeedback } from "../engine/store";
import {
  deskNodeRows,
  mainAgentRows,
  spacedId,
  type AgentRow,
  type DeskNode,
  type KnownAgent,
} from "./agent-ids";
import type { PlaceEntry } from "./picker-order";
import type { EvilCommandDefinition } from "./registry";

/** packages/desktop/src/ypaseo-desk-nodes.ts handles it. */
export const DESK_NODES_COMMAND = "ypaseo_desk_nodes";

const TEXT = {
  noAgents: "No agents to insert",
  deskFailed: "Could not read the desk",
  oldDesktop: "This desktop app cannot read the desk: update YPaseo",
  composerGone: "The composer is gone; nothing was inserted",
  inserted: "Inserted",
} as const;

function knownAgents(): KnownAgent[] {
  const hosts = getHostRuntimeStore().getHosts();
  const labels = new Map(hosts.map((host) => [host.serverId, host.label]));
  return Object.entries(useSessionStore.getState().sessions).flatMap(([serverId, session]) =>
    session
      ? [...session.agents.values()].map((agent) => {
          const workspace = agent.workspaceId ? session.workspaces.get(agent.workspaceId) : null;
          return {
            agent,
            serverId,
            workspace: workspace ? (workspace.title ?? workspace.name) : null,
            host: hosts.length > 1 ? (labels.get(serverId) ?? null) : null,
          };
        })
      : [],
  );
}

/** The agent whose tab is focused: the one a message typed now goes to. */
function currentAgentId(): string | null {
  const target = getEvilAppState().workspace ? focusedTabIn("main")?.tab.target : null;
  return target?.kind === "agent" ? target.agentId : null;
}

/** Rows that insert into the box the picker was opened over. */
function insertingInto(box: HTMLTextAreaElement, rows: readonly AgentRow[]): PlaceEntry[] {
  return rows.map((row) => ({
    ...row,
    aliases: [...row.aliases, row.agentId],
    run: () => insertId(box, row.agentId),
  }));
}

function insertId(opened: HTMLTextAreaElement, id: string): void {
  const box = opened.isConnected ? opened : composerForText();
  if (!box) {
    showEvilFeedback(TEXT.composerGone);
    return;
  }
  const text = spacedId(box.value.slice(0, box.selectionStart), id);
  // Typed into a focused box, it can be undone; the picker still holds the focus after S-RET.
  const typed =
    document.activeElement === box && box.ownerDocument.execCommand("insertText", false, text);
  if (!typed) {
    insertAtCaret(box, text);
  }
  showEvilFeedback(`${TEXT.inserted} ${id}`);
}

function openAgentIds(): boolean {
  const box = composerForText();
  if (!box) {
    return false;
  }
  const places = insertingInto(box, mainAgentRows(knownAgents(), currentAgentId()));
  if (places.length === 0) {
    showEvilFeedback(TEXT.noAgents);
    return true;
  }
  openPalette({ purpose: "agent-id", count: null, places });
  return true;
}

function deskFailure(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes(`Unknown desktop command: ${DESK_NODES_COMMAND}`)) {
    return TEXT.oldDesktop;
  }
  const reason = raw.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "").trim();
  return reason ? `${TEXT.deskFailed}: ${reason}` : TEXT.deskFailed;
}

function openDeskAgentIds(): boolean {
  const box = composerForText();
  const invoke = getDesktopHost()?.invoke;
  if (!box || !invoke) {
    return false;
  }
  const current = currentAgentId();
  // Open at once, so what is typed while the desk is read narrows the list and not the message.
  const serial = openPalette({ purpose: "desk-agent-id", count: null, loading: true });
  void (async () => {
    try {
      const nodes = (await invoke(DESK_NODES_COMMAND)) as DeskNode[];
      fillPalette(serial, insertingInto(box, deskNodeRows(nodes, knownAgents(), current)));
    } catch (error) {
      console.error("[ypaseo] reading the desk failed", error);
      if (fillPalette(serial, [])) {
        closePalette("dismissed");
        showEvilFeedback(deskFailure(error), 6000);
      }
    }
  })();
  return true;
}

function hasComposer(): boolean {
  return composerForText() !== null;
}

export const INSERT_AGENT_ID_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "insert-agent-id",
    label: "Insert an agent's id",
    description: "Pick a main agent, most recently active first, and insert its id in the composer",
    aliases: ["uuid", "paste agent id", "mention"],
    when: hasComposer,
    need: "a composer",
    run: openAgentIds,
  },
  {
    id: "insert-agent-id-from-desk",
    label: "Insert an agent's id from the desk",
    description: "Pick an unfinished agent-desk node and insert its agent's id in the composer",
    aliases: ["uuid", "agent-desk", "node", "coordinator"],
    when: () => hasComposer() && typeof getDesktopHost()?.invoke === "function",
    need: "a composer, in the desktop app",
    run: openDeskAgentIds,
  },
];
