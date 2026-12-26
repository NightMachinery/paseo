// YPaseo fork: see YPASEO.md (workspace starters). The starters of the selected host, and what of
// them the New workspace project picker shows. They are read when the screen opens and again each
// time the picker does, since a program may have added something to its list.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorkspaceStarter } from "@getpaseo/protocol/ypaseo/workspace-starters";
import type { ComboboxOption } from "@/components/ui/combobox";
import { useFetchQuery } from "@/data/query";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { starterForOption, starterItemRows, starterRows, type StarterChoice } from "./starters";

const NONE: WorkspaceStarter[] = [];

export interface StarterPickerState {
  list: readonly WorkspaceStarter[];
  /** Rows for the project picker. The items are found from there too, once something is typed. */
  options: ComboboxOption[];
  onSearchProjects: (query: string) => void;
  /** The starter whose items are shown. */
  shown: WorkspaceStarter | null;
  /** Shows a starter's items, if the option is a starter. */
  open: (optionId: string) => boolean;
  close: () => void;
  choice: StarterChoice | null;
}

export function useStarters(input: {
  serverId: string;
  pickerOpen: boolean;
  choice: StarterChoice | null;
}): StarterPickerState {
  const { serverId, pickerOpen, choice } = input;
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "workspaceStarters");
  const enabled = supported && isConnected && client !== null;
  const { data: list = NONE, refetch } = useFetchQuery({
    queryKey: ["workspace-starters", serverId],
    queryFn: () => client!.listWorkspaceStarters(),
    enabled,
    dataShape: "list",
    staleTimeMs: 0,
  });
  useEffect(() => {
    if (pickerOpen && enabled) void refetch();
  }, [enabled, pickerOpen, refetch]);

  const [searching, setSearching] = useState(false);
  const onSearchProjects = useCallback((query: string) => setSearching(query.trim() !== ""), []);
  const options = useMemo(() => {
    const items = searching
      ? list.flatMap((starter) =>
          starterItemRows(starter, { named: true }).map(({ option }) => option),
        )
      : [];
    return [...starterRows(list), ...items];
  }, [list, searching]);

  const [shownOption, setShownOption] = useState<string | null>(null);
  // A sheet that slides away keeps its page, and the next opening starts at the projects.
  const [wasOpen, setWasOpen] = useState(pickerOpen);
  if (wasOpen !== pickerOpen) {
    setWasOpen(pickerOpen);
    if (pickerOpen) setShownOption(null);
  }
  const shown = (shownOption && starterForOption(list, shownOption)) || null;
  const open = useCallback(
    (optionId: string) => {
      const found = starterForOption(list, optionId) !== undefined;
      if (found) setShownOption(optionId);
      return found;
    },
    [list],
  );
  const close = useCallback(() => setShownOption(null), []);

  return useMemo(
    () => ({ list, options, onSearchProjects, shown, open, close, choice }),
    [choice, close, list, onSearchProjects, open, options, shown],
  );
}
