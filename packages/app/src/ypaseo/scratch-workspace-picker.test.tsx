// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useCallback, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToastApi } from "@/components/toast-host";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import type { HostProjectListItem } from "@/projects/host-projects";
import { HostRuntimeStoreProvider, type HostRuntimeStore } from "@/runtime/host-runtime";
import { SCRATCH_WORKSPACE_OPTION_ID } from "./scratch-workspace";
import { starterOptionId } from "./workspace-starters/starters";
import {
  retargetMessagePayload,
  useYpaseoNewWorkspaceProjectPicker,
  useYpaseoScratchWorkspaceSubmit,
} from "./scratch-workspace-picker";

const createProjectDirectory = vi.fn();
const addProject = vi.fn();
const listWorkspaceStarters = vi.fn();
const client = { isConnected: true, createProjectDirectory, addProject, listWorkspaceStarters };
const acceptProjectSnapshot = vi.fn();

vi.mock("@/runtime/host-features", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/runtime/host-features")>()),
  useHostFeature: () => true,
}));

const hostRuntime = {
  getClient: () => client,
  acceptProjectSnapshot,
  getSnapshot: () => ({ connectionStatus: "online", client }),
  subscribe: () => () => {},
} as unknown as HostRuntimeStore;

vi.mock("@/runtime/host-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/runtime/host-runtime")>()),
  getHostRuntimeStore: () => hostRuntime,
}));

function project(projectId: string, projectName: string): HostProjectListItem {
  return {
    viewKey: `view-${projectId}`,
    projectKey: `key-${projectId}`,
    projectName,
    projectKind: "git",
    iconWorkingDir: `/work/${projectId}`,
    hosts: [
      {
        serverId: "host",
        projectId,
        iconWorkingDir: `/work/${projectId}`,
        worktreeSupport: "supported",
      },
    ],
    workspaceKeys: [],
  };
}

const alpha = project("alpha", "Alpha");
const beta = project("beta", "Beta");

function pickerInput(routeProject: HostProjectListItem | null) {
  return {
    selectedServerId: "host",
    noProject: { supported: false, requested: false, projectsLoaded: true, label: "No project" },
    projects: [alpha, beta],
    routeProject,
    routeProjectContextViewKey: routeProject?.viewKey ?? null,
    lastActiveProject: alpha,
    allowAllProjects: true,
    projectPickerOpen: false,
    setProjectPickerOpen: () => {},
    isScreenFocused: true,
  };
}

// Stable across renders, as the screen's inputs are: a fresh array on every
// render would make the upstream picker reconcile forever.
const unroutedInput = pickerInput(null);
const routedInput = pickerInput(beta);

const toast = { error: vi.fn() } as unknown as ToastApi & { error: ReturnType<typeof vi.fn> };
function Providers({ children }: { children: ReactNode }) {
  const [queries] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={queries}>
      <HostRuntimeStoreProvider store={hostRuntime}>
        <ToastApiProvider api={toast}>{children}</ToastApiProvider>
      </HostRuntimeStoreProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => void listWorkspaceStarters.mockResolvedValue([]));
afterEach(() => {
  vi.clearAllMocks();
});

describe("useYpaseoNewWorkspaceProjectPicker", () => {
  it("selects Scratch workspace, listed first, when the screen was not opened for a project", () => {
    const { result } = renderHook(() => useYpaseoNewWorkspaceProjectPicker(unroutedInput), {
      wrapper: Providers,
    });

    expect(result.current.projectPickerOptions[0]).toEqual({
      id: SCRATCH_WORKSPACE_OPTION_ID,
      label: "Scratch workspace",
      description: "New git repository in ~/tmp/paseo-workspaces",
    });
    expect(result.current.selectedProjectOptionId).toBe(SCRATCH_WORKSPACE_OPTION_ID);
    expect(result.current.ypaseoScratchWorkspace.selected).toBe(true);
    expect(result.current.selectedProject).toBeNull();
    expect(result.current.selectedSourceDirectory).toBeNull();
    expect(result.current.ypaseoScratchWorkspace.selected).toBe(true);
  });

  it.each([false, true])(
    "keeps Scratch as the generic default on empty Home (explicit No project: %s)",
    (requested) => {
      const input = {
        ...unroutedInput,
        projects: [],
        lastActiveProject: null,
        noProject: { supported: true, requested, projectsLoaded: true, label: "No project" },
      };
      const { result } = renderHook(() => useYpaseoNewWorkspaceProjectPicker(input), {
        wrapper: Providers,
      });
      expect(result.current.projectPickerOptions.some(({ label }) => label === "No project")).toBe(
        true,
      );
      expect(result.current.ypaseoScratchWorkspace.selected).toBe(!requested);
      expect(result.current.choice.kind).toBe(requested ? "no-project" : "unset");
    },
  );

  it("keeps the routed project when the screen was opened for one", () => {
    const { result } = renderHook(() => useYpaseoNewWorkspaceProjectPicker(routedInput), {
      wrapper: Providers,
    });

    expect(result.current.selectedProject).toEqual(beta);
    expect(result.current.projectPickerOptions[0]?.id).toBe(SCRATCH_WORKSPACE_OPTION_ID);
    expect(result.current.ypaseoScratchWorkspace.selected).toBe(false);
  });

  it("switches between a project and Scratch workspace", () => {
    const { result } = renderHook(() => useYpaseoNewWorkspaceProjectPicker(unroutedInput), {
      wrapper: Providers,
    });
    const betaOption = result.current.projectPickerOptions.find((o) => o.label === "Beta")!;

    act(() => result.current.handleSelectProjectOption(betaOption.id));
    expect(result.current.selectedProject).toEqual(beta);
    expect(result.current.ypaseoScratchWorkspace.selected).toBe(false);

    act(() => result.current.handleSelectProjectOption(SCRATCH_WORKSPACE_OPTION_ID));
    expect(result.current.selectedProject).toBeNull();
    expect(result.current.ypaseoScratchWorkspace.selected).toBe(true);
  });
});

describe("useYpaseoScratchWorkspaceSubmit", () => {
  function useScreen() {
    const picker = useYpaseoNewWorkspaceProjectPicker(unroutedInput);
    const calls = useCallback(
      async (payload: { text: string; cwd: string }) => {
        // Upstream handlers read the selected project from their render.
        submitted.push({ payload, sourceDirectory: picker.selectedSourceDirectory });
      },
      [picker.selectedSourceDirectory],
    );
    const submit = useYpaseoScratchWorkspaceSubmit(
      picker.ypaseoScratchWorkspace,
      calls,
      retargetMessagePayload,
    );
    return { picker, submit };
  }
  const submitted: { payload: { text: string; cwd: string }; sourceDirectory: string | null }[] =
    [];

  // The wrapper waits for a render, which React holds back until an awaited
  // act() returns, so submit outside act and wait for the outcome instead.
  async function submitAndWait(
    run: (payload: { text: string; cwd: string }) => Promise<void>,
    text: string,
    until: () => void,
  ) {
    let submission!: Promise<void>;
    act(() => {
      submission = run({ text, cwd: "" });
    });
    await waitFor(until);
    await submission;
  }

  afterEach(() => {
    submitted.length = 0;
  });

  it("creates the scratch project, then submits from a render where it is selected", async () => {
    createProjectDirectory.mockImplementation(async ({ name }: { name: string }) => ({
      requestId: "r",
      directoryPath: `/home/me/tmp/paseo-workspaces/${name}`,
      project: {
        projectId: `proj-${name}`,
        projectDisplayName: name,
        projectRootPath: `/home/me/tmp/paseo-workspaces/${name}`,
        projectKind: "git",
      },
      error: null,
      errorCode: null,
    }));
    const { result } = renderHook(useScreen, { wrapper: Providers });

    await submitAndWait(result.current.submit, "hello", () => expect(submitted).toHaveLength(1));

    expect(createProjectDirectory).toHaveBeenCalledTimes(1);
    const directory = submitted[0]?.sourceDirectory;
    expect(directory).toMatch(/^\/home\/me\/tmp\/paseo-workspaces\/[a-z]+-[a-z]+-[a-z]+$/);
    expect(submitted).toEqual([
      { payload: { text: "hello", cwd: directory }, sourceDirectory: directory },
    ]);
    expect(acceptProjectSnapshot).toHaveBeenCalledWith(
      "host",
      expect.objectContaining({ projectRootPath: directory }),
    );
    expect(result.current.picker.selectedProject?.iconWorkingDir).toBe(directory);
    expect(result.current.picker.selectedProjectOptionId).toBe(SCRATCH_WORKSPACE_OPTION_ID);

    // A retry reuses the project instead of making another.
    await submitAndWait(result.current.submit, "again", () => expect(submitted).toHaveLength(2));
    expect(createProjectDirectory).toHaveBeenCalledTimes(1);
    expect(submitted[1]?.payload.cwd).toBe(directory);
  });

  it("opens the folder of a starter's item instead", async () => {
    listWorkspaceStarters.mockResolvedValue([
      {
        id: "recipes",
        title: "Recipes",
        error: null,
        items: [{ title: "Bread", cwd: "/recipes/bread", agent: {} }],
      },
    ]);
    addProject.mockResolvedValue({
      requestId: "r",
      project: {
        projectId: "recipes",
        projectDisplayName: "recipes",
        projectRootPath: "/recipes",
        projectKind: "git",
      },
      error: null,
    });
    const { result } = renderHook(useScreen, { wrapper: Providers });
    const labels = () => result.current.picker.projectPickerOptions.map(({ label }) => label);
    await waitFor(() =>
      expect(labels()).toEqual(["Scratch workspace", "Recipes", "Alpha", "Beta"]),
    );
    act(() => result.current.picker.ypaseoStarters.onSearchProjects("bre"));
    const bread = result.current.picker.projectPickerOptions.find((o) => o.label === "Bread")!;
    act(() => result.current.picker.handleSelectProjectOption(bread.id));
    expect(result.current.picker.selectedProjectOptionId).toBe(starterOptionId("recipes"));
    expect(result.current.picker.selectedSourceDirectory).toBe("/recipes/bread");

    await submitAndWait(result.current.submit, "hi", () => expect(submitted).toHaveLength(1));
    expect(addProject).toHaveBeenCalledWith("/recipes/bread");
    expect(createProjectDirectory).not.toHaveBeenCalled();
    // The item's folder, even inside a larger project.
    expect(submitted[0]?.payload.cwd).toBe("/recipes/bread");
    expect(result.current.picker.selectedProject?.hosts[0]).toMatchObject({
      projectId: "recipes",
      worktreeSupport: "unsupported",
    });
  });

  it("shows the error and does not submit when the host refuses", async () => {
    createProjectDirectory.mockResolvedValue({
      requestId: "r",
      directoryPath: null,
      project: null,
      error: "Permission denied creating directory",
      errorCode: "permission_denied",
    });
    const { result } = renderHook(useScreen, { wrapper: Providers });

    await submitAndWait(result.current.submit, "hello", () =>
      expect(toast.error).toHaveBeenCalled(),
    );

    expect(submitted).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith("Permission denied creating directory");
    expect(result.current.picker.selectedProject).toBeNull();
  });
});
