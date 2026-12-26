// YPaseo fork: see YPASEO.md. "@@" in the composer lists the main agents and inserts the id of the
// one picked. Pure: use-agent-id-autocomplete.ts reads the stores and the composer.
import type { AutocompleteOption } from "@/components/ui/autocomplete";
import type { AgentRow } from "@/ypaseo/evil/commands/agent-ids";
import { orderBySource } from "@/ypaseo/evil/commands/picker-order";

const TRIGGER = "@@";

export interface AgentMention {
  /** Where the trigger starts. */
  start: number;
  /** The caret: the end of what was typed. */
  end: number;
  query: string;
}

export type AgentIdOption = AutocompleteOption & { agentId: string };

/**
 * The "@@…" the caret is at the end of. What follows it may hold spaces, so several words narrow
 * the list; "@@ " is none, which leaves a diff's "@@ -1,3 +1,4 @@" alone.
 */
export function findAgentMention(text: string, caret: number): AgentMention | null {
  const end = Math.max(0, Math.min(caret, text.length));
  const line = text.slice(text.lastIndexOf("\n", end - 1) + 1, end);
  const at = line.lastIndexOf(TRIGGER);
  if (at < 0 || (at > 0 && /[\w@+]/.test(line[at - 1]))) {
    return null;
  }
  const query = line.slice(at + TRIGGER.length);
  return /^[\s@]/.test(query) ? null : { start: end - query.length - TRIGGER.length, end, query };
}

/** The matching agents, in the picker's order: most recent first, but not the agent written to. */
export function agentIdOptions(rows: readonly AgentRow[], query: string): AgentIdOption[] {
  return orderBySource(rows, query).map(({ item }) => ({
    id: item.key,
    agentId: item.agentId,
    label: item.label,
    icon: "agent",
    description: item.detail ?? undefined,
    tag: item.status?.label,
  }));
}

/** The text with the id in place of the mention, a space after it, and the caret behind that. */
export function insertAgentId(
  text: string,
  mention: AgentMention,
  agentId: string,
): { text: string; caret: number } {
  const after = text.slice(mention.end);
  const space = /^[\s.,;:!?)\]}]/.test(after) ? "" : " ";
  const before = `${text.slice(0, mention.start)}${agentId}${space}`;
  return { text: before + after, caret: before.length };
}
