// YPaseo fork: see YPASEO.md. Adds "Scratch workspace" and the host's workspace starters to the
// New workspace project picker, and resolves the chosen one into a real project when the first
// message is sent. The
// screen calls these in place of the upstream picker hook and around its
// submit handlers; the logic lives in ./scratch-workspace.ts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComboboxOption } from "@/components/ui/combobox";
import { useToast } from "@/contexts/toast-context";
import { registerProjectDescriptor } from "@/hooks/open-project";
import type { HostProjectListItem } from "@/projects/host-projects";
import { i18n } from "@/i18n/i18next";
import { useHostFeature } from "@/runtime/host-features";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import {
  NO_PROJECT_OPTION_ID,
  useNewWorkspaceProjectPicker,
} from "@/screens/new-workspace/project-picker";
import { useSessionStore } from "@/stores/session-store";
import { toErrorMessage } from "@/utils/error-messages";
import {
  buildScratchWorkspacePickerItem,
  createScratchProject,
  isScratchWorkspaceDefault,
  openFolderProject,
  SCRATCH_WORKSPACE_DESCRIPTION,
  SCRATCH_WORKSPACE_LABEL,
  SCRATCH_WORKSPACE_OPTION_ID,
  type ScratchProjectTarget,
} from "./scratch-workspace";
import { useStarterRequest } from "./workspace-starters/starter-request";
import {
  starterItemForOption,
  starterOptionId,
  type StarterChoice,
} from "./workspace-starters/starters";
import { useStarters, type StarterPickerState } from "./workspace-starters/use-starters";

type PickerInput = Parameters<typeof useNewWorkspaceProjectPicker>[0] & {
  /** The project picker is open. */
  projectPickerOpen: boolean;
  setProjectPickerOpen: (open: boolean) => void;
  /** Another New workspace screen can be mounted below this one, or below Settings. */
  isScreenFocused: boolean;
};
type PickerState = ReturnType<typeof useNewWorkspaceProjectPicker>;

export interface YpaseoScratchWorkspaceController {
  /** Scratch workspace, or a starter's item, is the selected picker option. */
  selected: boolean;
  /** The project already created for it. */
  target: ScratchProjectTarget | null;
  /** Creates its project and makes that the screen's selected project. */
  create: () => Promise<ScratchProjectTarget>;
}

/** What is selected instead of a project. */
type Place = "scratch" | StarterChoice | null;

function usePlace(serverId: string, contextKey: string | null, isScreenFocused: boolean) {
  const defaultPlace: Place = isScratchWorkspaceDefault(contextKey) ? "scratch" : null;
  // A manual choice holds until the screen is opened for another project, like
  // the upstream picker's manual selection. A starter belongs to its host.
  const [choice, setChoice] = useState<{ contextKey: string | null; place: Place }>(() => ({
    contextKey,
    place: defaultPlace,
  }));
  const setPlace = useCallback((place: Place) => setChoice({ contextKey, place }), [contextKey]);
  const { place } = choice;
  const isElsewhere = place !== null && place !== "scratch" && place.serverId !== serverId;
  const holds = choice.contextKey === contextKey && !isElsewhere;

  const requested = useStarterRequest((state) => state.choice);
  useEffect(() => {
    if (!isScreenFocused || requested?.serverId !== serverId) return;
    useStarterRequest.setState({ choice: null });
    setPlace(requested);
  }, [isScreenFocused, requested, serverId, setPlace]);
  return { place: holds ? place : defaultPlace, setPlace };
}

/** The project of the place, made when the first message is sent. */
function usePlaceProject(serverId: string, place: Place): YpaseoScratchWorkspaceController {
  const supportsCreateDirectory = useHostFeature(serverId, "projectCreateDirectory");
  const [created, setCreated] = useState<{ place: Place; target: ScratchProjectTarget } | null>(
    null,
  );
  const isCurrent = created?.place === place && created?.target.serverId === serverId;
  const target = place && isCurrent ? created.target : null;
  const create = useCallback(async () => {
    const cwd = place && place !== "scratch" ? place.item.cwd : null;
    if (cwd === null && !supportsCreateDirectory) {
      throw new Error("Update the host to start a scratch workspace.");
    }
    const client = getHostRuntimeStore().getClient(serverId);
    if (!client?.isConnected) {
      throw new Error(i18n.t("workspaceSetup.errors.hostDisconnected"));
    }
    const made = await (cwd === null
      ? createScratchProject({ client, serverId })
      : openFolderProject({ client, serverId, cwd }));
    registerProjectDescriptor({
      serverId,
      project: made.descriptor,
      upsertProject: (id, project) => getHostRuntimeStore().acceptProjectSnapshot(id, project),
      setHasHydratedWorkspaces: useSessionStore.getState().setHasHydratedWorkspaces,
    });
    setCreated({ place, target: made });
    return made;
  }, [place, serverId, supportsCreateDirectory]);
  const selected = place !== null;
  return useMemo(() => ({ selected, target, create }), [create, selected, target]);
}

export function useYpaseoNewWorkspaceProjectPicker(input: PickerInput): PickerState & {
  ypaseoScratchWorkspace: YpaseoScratchWorkspaceController;
  ypaseoStarters: StarterPickerState;
} {
  const picker = useNewWorkspaceProjectPicker(input);
  const { selectedServerId, routeProjectContextViewKey, isScreenFocused } = input;
  const placeContext = input.noProject.requested
    ? NO_PROJECT_OPTION_ID
    : routeProjectContextViewKey;
  const { place, setPlace } = usePlace(selectedServerId, placeContext, isScreenFocused);
  const ypaseoScratchWorkspace = usePlaceProject(selectedServerId, place);
  const starter = place === "scratch" ? null : place;
  const starters = useStarters({
    serverId: selectedServerId,
    isScreenFocused,
    pickerOpen: input.projectPickerOpen,
    setPickerOpen: input.setProjectPickerOpen,
    choice: starter,
  });

  const scratchItem = useMemo(
    () => buildScratchWorkspacePickerItem(selectedServerId),
    [selectedServerId],
  );
  const projectPickerOptions = useMemo<ComboboxOption[]>(
    () => [
      {
        id: SCRATCH_WORKSPACE_OPTION_ID,
        label: SCRATCH_WORKSPACE_LABEL,
        description: SCRATCH_WORKSPACE_DESCRIPTION,
      },
      ...starters.options,
      ...picker.projectPickerOptions,
    ],
    [picker.projectPickerOptions, starters.options],
  );
  const projectByOptionId = useMemo(
    () =>
      new Map<string, HostProjectListItem>([
        [SCRATCH_WORKSPACE_OPTION_ID, scratchItem],
        ...picker.projectByOptionId,
      ]),
    [picker.projectByOptionId, scratchItem],
  );
  const selectProject = picker.handleSelectProjectOption;
  const handleSelectProjectOption = useCallback(
    (id: string) => {
      if (id === SCRATCH_WORKSPACE_OPTION_ID) {
        setPlace("scratch");
        return;
      }
      const found = starterItemForOption(starters.list, id);
      if (found) {
        setPlace({ serverId: selectedServerId, starter: found.starter, item: found.item });
        return;
      }
      if (id === NO_PROJECT_OPTION_ID && input.noProject.supported) {
        setPlace(null);
        selectProject(id);
        return;
      }
      if (!picker.projectByOptionId.has(id)) return;
      setPlace(null);
      selectProject(id);
    },
    [
      input.noProject.supported,
      picker.projectByOptionId,
      selectProject,
      selectedServerId,
      setPlace,
      starters.list,
    ],
  );
  const own = {
    projectPickerOptions,
    projectByOptionId,
    handleSelectProjectOption,
    ypaseoScratchWorkspace,
    ypaseoStarters: starters,
  };
  if (!place) return { ...picker, ...own };
  const { target } = ypaseoScratchWorkspace;
  return {
    ...own,
    choice: target ? { kind: "project", project: target.project } : { kind: "unset" },
    selectedProject: target?.project ?? null,
    selectedSourceDirectory: target?.sourceDirectory ?? starter?.item.cwd ?? null,
    selectedProjectOptionId: starter
      ? starterOptionId(starter.starter.id)
      : SCRATCH_WORKSPACE_OPTION_ID,
  };
}

/** Points a composer message at the scratch project, as the screen's `cwd` would have. */
export function retargetMessagePayload<P extends { cwd: string }>(
  args: [P],
  sourceDirectory: string,
): [P] {
  return [{ ...args[0], cwd: sourceDirectory }];
}

async function createAndRender(
  create: () => Promise<ScratchProjectTarget>,
  waiters: ((target: ScratchProjectTarget) => void)[],
): Promise<ScratchProjectTarget> {
  const rendered = new Promise<ScratchProjectTarget>((resolve) => {
    waiters.push(resolve);
  });
  try {
    await create();
  } catch (error) {
    waiters.length = 0;
    throw error;
  }
  return rendered;
}

/**
 * Wraps a New workspace submit handler. With Scratch workspace selected, it first creates the
 * scratch project, waits until the screen has rendered with that project
 * selected, and then runs the handler from that render, so the upstream
 * creation path sees an ordinary project. A failure shows a toast and leaves
 * the composer as it was.
 */
export function useYpaseoScratchWorkspaceSubmit<A extends unknown[]>(
  scratch: YpaseoScratchWorkspaceController,
  handler: (...args: A) => Promise<void>,
  retarget?: (args: A, sourceDirectory: string) => A,
): (...args: A) => Promise<void> {
  const toast = useToast();
  const latest = useRef({ handler, target: scratch.target });
  const waiters = useRef<((target: ScratchProjectTarget) => void)[]>([]);
  const creating = useRef<Promise<ScratchProjectTarget> | null>(null);
  const { create, selected } = scratch;

  useLayoutEffect(() => {
    latest.current = { handler, target: scratch.target };
    const target = scratch.target;
    if (!target || waiters.current.length === 0) return;
    for (const resolve of waiters.current.splice(0)) resolve(target);
  });

  return useCallback(
    async (...args: A) => {
      if (!selected) {
        await latest.current.handler(...args);
        return;
      }
      let target = latest.current.target;
      if (!target) {
        // A second submit while the first is still creating waits for the same project.
        creating.current ??= createAndRender(create, waiters.current).finally(() => {
          creating.current = null;
        });
        try {
          target = await creating.current;
        } catch (error) {
          toast.error(toErrorMessage(error));
          return;
        }
      }
      const nextArgs = retarget ? retarget(args, target.sourceDirectory) : args;
      await latest.current.handler(...nextArgs);
    },
    [create, retarget, selected, toast],
  );
}
