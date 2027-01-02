import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { seedSessionWorkspaces } from "@/test/seed-session";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { resolveOpenNewWorkspaceRoute } from "./sidebar-nav-rows";

// YPaseo fork: New workspace starts in the scratch workspace. The upstream tests below cover the
// route without that change. See YPASEO.md.
const fork = vi.hoisted(() => ({ startsInScratch: false }));
vi.mock("@/ypaseo/local-changes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ypaseo/local-changes")>()),
  get NEW_WORKSPACE_STARTS_IN_SCRATCH() {
    return fork.startsInScratch;
  },
}));

const SERVER_ID = "srv-nav";

function makeWorkspace(overrides: Partial<WorkspaceDescriptor> = {}): WorkspaceDescriptor {
  return {
    id: "ws-1",
    projectId: "prj-1",
    projectDisplayName: "Project 1",
    projectRootPath: "/repo/prj-1",
    workspaceDirectory: "/repo/prj-1/ws-1",
    projectKind: "git",
    workspaceKind: "worktree",
    name: "ws-1",
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: null,
    scripts: [],
    createdAt: null,
    lastUserMessageAt: null,
    ...overrides,
  };
}

describe("resolveOpenNewWorkspaceRoute", () => {
  beforeEach(() => {
    useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
    seedSessionWorkspaces(SERVER_ID, new Map([["ws-1", makeWorkspace()]]));
  });

  afterEach(() => {
    fork.startsInScratch = false;
    useSessionStore.getState().clearSession(SERVER_ID);
  });

  it("reads the latest active workspace from session state without subscription", () => {
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            status: "running",
            diffStat: { additions: 10, deletions: 2 },
            projectId: "prj-updated",
            projectRootPath: "/repo/prj-updated",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toEqual(
      buildNewWorkspaceRoute({
        serverId: SERVER_ID,
        sourceDirectory: "/repo/prj-updated",
        projectId: "prj-updated",
      }),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), null, null)).toEqual(
      buildNewWorkspaceRoute(),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "missing")).toEqual(
      buildNewWorkspaceRoute({ serverId: SERVER_ID }),
    );
  });

  it("names only the host in a YPaseo build, so the scratch workspace stays selected", () => {
    fork.startsInScratch = true;
    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toBe(
      `/new?serverId=${SERVER_ID}`,
    );
  });

  it("opens New workspace on the host, with no project, from a workspace that has none", () => {
    useSessionStore.getState().updateSessionServerInfo(SERVER_ID, {
      serverId: SERVER_ID,
      hostname: SERVER_ID,
      version: "0.21.3",
      features: { projectlessWorkspaces: true },
    });
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            projectId: null,
            projectDisplayName: null,
            projectRootPath: null,
            projectKind: null,
            workspaceKind: "directory",
            workspaceDirectory: "/home/me/.paseo/workspaces/ws-1",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toBe(
      `/new?serverId=${SERVER_ID}&noProject=1`,
    );
  });

  it("opens New workspace on the host's default project when the host cannot start one with no project", () => {
    seedSessionWorkspaces(
      SERVER_ID,
      new Map([
        [
          "ws-1",
          makeWorkspace({
            projectId: null,
            projectDisplayName: null,
            projectRootPath: null,
            projectKind: null,
            workspaceKind: "directory",
          }),
        ],
      ]),
    );

    expect(resolveOpenNewWorkspaceRoute(useSessionStore.getState(), SERVER_ID, "ws-1")).toBe(
      `/new?serverId=${SERVER_ID}`,
    );
  });
});
