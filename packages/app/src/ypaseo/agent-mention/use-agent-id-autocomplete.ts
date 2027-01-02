// YPaseo fork: see YPASEO.md. The composer's autocomplete for "@@": the main agents and the
// desk's nodes, and the id of the one picked goes in. Works wherever the composer does, so on a phone too.
import { useCallback, useMemo } from "react";
import type { AutocompleteOption, AutocompleteStatus } from "@/components/ui/autocomplete";
import { orderAutocompleteOptions } from "@/components/ui/autocomplete-utils";
import type { useAgentAutocomplete } from "@/hooks/use-agent-autocomplete";
import { useAutocomplete } from "@/hooks/use-autocomplete";
import { mentionRows } from "@/ypaseo/evil/commands/agent-ids";
import { useDeskNodes } from "./desk-nodes";
import { knownAgents } from "./known-agents";
import { agentIdOptions, findAgentMention, insertAgentId, type AgentIdOption } from "./mention";
import { useMentionSettings } from "./settings";

type Result = ReturnType<typeof useAgentAutocomplete>;
type Snapshot = Parameters<Result["onSelectOption"]>[1];
type KeyPress = Parameters<Result["onKeyPress"]>[0];

const NO_ROWS: ReturnType<typeof mentionRows> = [];
const NO_AGENT: AutocompleteStatus = { kind: "empty", message: "No matching agent" };

/** What the composer shows for the "@@" at the caret; null without one. */
export function useAgentIdAutocomplete(input: {
  text: string;
  cursorIndex: number;
  /** The agent written to: listed, but not first. */
  agentId: string;
  replaceText: (text: string, selection?: { start: number; end: number }) => void;
  onApplied: () => void;
}): Result | null {
  const { text, cursorIndex, agentId, replaceText, onApplied } = input;
  const mention = useMemo(() => findAgentMention(text, cursorIndex), [text, cursorIndex]);
  const isOpen = mention !== null;
  const listsDesk = useMentionSettings((state) => state.deskNodes);
  const deskNodes = useDeskNodes(isOpen && listsDesk);
  // Read once per mention (and when the desk answers), so the rows hold still while agents work.
  const rows = useMemo(
    () => (isOpen ? mentionRows(knownAgents(), deskNodes, agentId) : NO_ROWS),
    [isOpen, deskNodes, agentId],
  );
  const query = mention?.query ?? "";
  const options = useMemo(
    () => (isOpen ? orderAutocompleteOptions(agentIdOptions(rows, query)) : []),
    [isOpen, rows, query],
  );
  // Words that match nothing are a sentence, not a search.
  const isVisible = isOpen && (options.length > 0 || !/\s/.test(query));

  const onSelectOption = useCallback(
    (option: AutocompleteOption, snapshot?: Snapshot) => {
      const current = snapshot?.text ?? text;
      const at = findAgentMention(current, snapshot?.selection.start ?? cursorIndex);
      if (!at) return;
      const next = insertAgentId(current, at, (option as AgentIdOption).agentId);
      replaceText(next.text, { start: next.caret, end: next.caret });
      onApplied();
    },
    [cursorIndex, onApplied, replaceText, text],
  );
  const onSelectByKey = useCallback(
    (option: AutocompleteOption, event?: KeyPress) => {
      // A key can land before the list has caught up with the text; never pick from an older list.
      const typed = event?.input;
      if (typed && findAgentMention(typed.text, typed.selection.start)?.query !== query) return;
      onSelectOption(option, typed);
    },
    [onSelectOption, query],
  );
  const { selectedIndex, onKeyPress } = useAutocomplete({
    isVisible,
    scope: agentId,
    options,
    query,
    onSelectOption: onSelectByKey,
  });

  if (!isVisible) return null;
  return {
    isVisible,
    options,
    selectedIndex,
    status: options.length > 0 ? null : NO_AGENT,
    onSelectOption,
    onKeyPress,
  };
}
