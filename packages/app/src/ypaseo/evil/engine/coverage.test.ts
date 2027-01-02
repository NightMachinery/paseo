// YPaseo fork: see YPASEO.md. The coverage rule: every user-facing stock action has an evil command
// or a recorded reason, every evil command is reachable, and every map and card points at something
// real: Paseo's registered actions, the command center's entries, which are built at run time, and
// the keymap's own cross-references.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildWorkspaceCommandCenterContributions,
  type WorkspaceCommandCenterLabels,
  type WorkspaceCommandCenterSource,
} from "@/command-center/workspace-contributions";
import { CORE_ACTIONS } from "@/core-actions/internal/actions";
import type { GitAction, GitActionId } from "@/git/policy";
import type { ActionRegistry } from "@/actions";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";
import { CHEATSHEET_CARDS } from "../commands/help";
import {
  AGENT_CONTROL_GROUP_COMMANDS,
  DYNAMIC_CONTRIBUTION_COMMANDS,
  GIT_ACTION_COMMANDS,
  STATIC_CONTRIBUTION_COMMANDS,
} from "../commands/stock";
import { CORE_ACTION_COMMANDS, type StockMapping } from "../commands/core-action-commands";
import { STOCK_COMMANDS } from "../commands/stock-commands";
import { CONTEXT_MAPS } from "../keymap/keyfile";
import { DETECTED_CONTEXTS } from "./focus.web";
import { getEvilAppState, updateEvilAppState } from "./app-state";
import { getEvilRuntime } from "./runtime.web";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function source(file: string): string {
  return readFileSync(path.join(SRC, file), "utf8");
}

/** The ids written on their own line as `id: "..."` in a stock file (not inline action ids). */
function ownLineIds(text: string, indent: number): string[] {
  const pattern = new RegExp(`^ {${indent}}id: "([a-z0-9-]+)",$`, "gm");
  return [...text.matchAll(pattern)].map((match) => match[1]);
}

function hasMapping(map: Record<string, StockMapping>, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(map, id);
}

// --- the workspace's entries, built with every capability on ----------------------------------

/** The members of the GitActionId union, read from git/policy.ts (not from the map under test). */
function gitActionIds(): GitActionId[] {
  const union = /export type GitActionId =([^;]+);/.exec(source("git/policy.ts"))?.[1] ?? "";
  const ids = [...union.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
  return ids.filter((id): id is GitActionId => isGitActionId(id));
}

/** Every string gitActionIds reads is a member of the union it reads them from. */
function isGitActionId(id: string): id is GitActionId {
  return id.length > 0;
}

function gitAction(id: GitActionId): GitAction {
  return {
    id,
    label: id,
    pendingLabel: id,
    successLabel: id,
    disabled: false,
    status: "idle",
    startsGroup: false,
    handler: () => undefined,
  };
}

const LABELS: WorkspaceCommandCenterLabels = {
  section: "section",
  newAgent: "newAgent",
  newTerminal: "newTerminal",
  newBrowser: "newBrowser",
  splitRight: "splitRight",
  splitDown: "splitDown",
  changes: "changes",
  files: "files",
  pullRequest: "pullRequest",
  openPanel: (name, placement) => `${name} ${placement}`,
  previousTab: "previousTab",
  nextTab: "nextTab",
  closeCurrentTab: "closeCurrentTab",
  reopenClosedTab: "reopenClosedTab",
  toggleMaximizePane: "toggleMaximizePane",
  renameAgent: "renameAgent",
  renameTerminal: "renameTerminal",
  reloadAgent: "reloadAgent",
  copyResumeCommand: "copyResumeCommand",
  copyAgentId: "copyAgentId",
  copyTerminalId: "copyTerminalId",
  copyFilePath: "copyFilePath",
  revealInFiles: "revealInFiles",
  closeTabsLeft: "closeTabsLeft",
  closeTabsRight: "closeTabsRight",
  closeOtherTabs: "closeOtherTabs",
  focusPaneLeft: "focusPaneLeft",
  focusPaneRight: "focusPaneRight",
  focusPaneUp: "focusPaneUp",
  focusPaneDown: "focusPaneDown",
  moveTabLeft: "moveTabLeft",
  moveTabRight: "moveTabRight",
  moveTabUp: "moveTabUp",
  moveTabDown: "moveTabDown",
  closePane: "closePane",
  toggleFocusMode: "toggleFocusMode",
  toggleExplorerSidebar: "toggleExplorerSidebar",
  archiveWorkspace: "archiveWorkspace",
  rename: "rename",
  copyPath: "copyPath",
  copyBranchName: "copyBranchName",
  pin: "pin",
  unpin: "unpin",
  showSetup: "showSetup",
  labelsGroup: "labelsGroup",
};

interface Recorded {
  dispatched: string[];
  git: GitAction[];
}

function fullSource(
  activeTabKind: WorkspaceTabTarget["kind"] | null,
  isGit: boolean,
  recorded: Recorded,
): WorkspaceCommandCenterSource {
  const [primary, ...rest] = gitActionIds().map(gitAction);
  return {
    gitActions: { primary, secondary: rest.slice(0, 2), menu: rest.slice(2) },
    labels: LABELS,
    icons: {},
    shortcutKeys: () => undefined,
    capabilities: {
      canSplitPanes: true,
      canMaximizePane: true,
      canArchive: true,
      canOpenBrowserTabs: true,
      isGit,
      canPin: true,
      canShowSetup: true,
    },
    activeTabKind,
    activeTabIndex: 1,
    activeTabCount: 3,
    currentBranch: "main",
    isPinned: false,
    labelCatalog: [{ name: "urgent", assigned: false }],
    dispatch: (action) => recorded.dispatched.push(action),
    runGitAction: (action) => recorded.git.push(action),
    copyPath: () => undefined,
    copyBranchName: () => undefined,
    toggleLabel: () => undefined,
  };
}

const TAB_KINDS: readonly (WorkspaceTabTarget["kind"] | null)[] = [
  null,
  "agent",
  "terminal",
  "browser",
  "file",
  "draft",
];

/** Whether an evil command or a reason covers a workspace entry, judged by what it ran. */
function isWorkspaceEntryCovered(id: string, recorded: Recorded): boolean {
  const action = recorded.dispatched[0];
  if (action) {
    return hasMapping(CORE_ACTION_COMMANDS, action);
  }
  const git = recorded.git[0];
  if (git) {
    return hasMapping(GIT_ACTION_COMMANDS, git.id);
  }
  if (id.startsWith("workspace:label:")) {
    return hasMapping(DYNAMIC_CONTRIBUTION_COMMANDS, "workspace:label");
  }
  return hasMapping(STATIC_CONTRIBUTION_COMMANDS, `workspace:${id}`);
}

describe("coverage: Paseo's registered actions", () => {
  const registered = CORE_ACTIONS.map((action) => action.id);

  it("has a command or a reason for each, and none for an action that is gone", () => {
    expect(Object.keys(CORE_ACTION_COMMANDS).toSorted()).toEqual(registered.toSorted());
  });

  it("runs only actions that are registered", () => {
    const { registry, workspace } = getEvilAppState();
    const ran = new Map<string, string[]>();
    let current = "";
    const recorder = {
      dispatch: (actionId: string) => {
        ran.set(current, [...(ran.get(current) ?? []), actionId]);
        return false;
      },
    } as unknown as ActionRegistry;
    try {
      updateEvilAppState({ registry: recorder });
      for (const command of STOCK_COMMANDS) {
        current = command.id;
        // These press a button of the page, which this test does not have.
        if (current !== "schedule-toggle-no-tools") command.run(1);
      }
    } finally {
      updateEvilAppState({ registry, workspace });
    }
    const pairs: { command: string; id: string }[] = [];
    for (const [command, ids] of ran) for (const id of ids) pairs.push({ command, id });
    const unknown = pairs.filter(({ id }) => !registered.includes(id));
    expect(unknown).toEqual([]);
    // A label names the key of the command its action maps to, so the two have to agree.
    const wrong = pairs.filter(
      ({ command, id }) => !id.endsWith(".index") && CORE_ACTION_COMMANDS[id]?.command !== command,
    );
    expect(wrong).toEqual([]);
  });
});

describe("coverage: the command center", () => {
  it("reads the git actions from the stock union", () => {
    expect(gitActionIds()).toContain("merge-from-base");
  });

  it("covers every workspace entry: its dispatcher action, git action, or own mapping", () => {
    const uncovered = new Set<string>();
    for (const kind of TAB_KINDS) {
      for (const isGit of [true, false]) {
        const recorded: Recorded = { dispatched: [], git: [] };
        const entries = buildWorkspaceCommandCenterContributions(fullSource(kind, isGit, recorded));
        for (const entry of entries) {
          recorded.dispatched.length = 0;
          recorded.git.length = 0;
          void entry.run?.();
          const covered = isWorkspaceEntryCovered(entry.id, recorded);
          if (!covered) {
            uncovered.add(`workspace:${entry.id}`);
          }
        }
      }
    }
    expect([...uncovered]).toEqual([]);
  });

  it("covers every root entry", () => {
    const ids = [
      ...ownLineIds(source("command-center/root-registration.tsx"), 8),
      ...ownLineIds(source("command-center/root-contributions.ts"), 4),
    ];
    expect(ids.length).toBeGreaterThan(5);
    const missing = ids.filter((id) => !hasMapping(STATIC_CONTRIBUTION_COMMANDS, `root:${id}`));
    expect(missing).toEqual([]);
  });

  it("covers every group of an agent's controls", () => {
    const groups = ownLineIds(source("command-center/agent-control-contributions.ts"), 4);
    expect(groups).toContain("switch-model");
    const missing = groups.filter((id) => !hasMapping(AGENT_CONTROL_GROUP_COMMANDS, id));
    expect(missing).toEqual([]);
  });

  it("knows every place that registers command-center entries", () => {
    // Each file that calls useCommandCenterActions, and the source it registers under.
    const known: Record<string, string> = {
      "command-center/root-registration.tsx": "root",
      "command-center/workspace-registration.tsx": "workspace",
      "command-center/agent-control-registration.tsx": "agent",
      "components/rewind/command-center-registration.tsx": "rewind",
      "plugins/command-center/registration.tsx": "plugins",
      "ypaseo/evil/host.web.tsx": "ypaseo-evil",
      "ypaseo/model-upgrade/host.tsx": "model-upgrade",
      "ypaseo/recent-dictations.tsx": "recent-dictations",
      "ypaseo/mic-hold/host.tsx": "mic-hold",
      "ypaseo/open-transcript-host.tsx": "ypaseo-open-transcript",
    };
    const found = filesCalling("useCommandCenterActions({");
    expect(found.filter((file) => !(file in known))).toEqual([]);
    const staticSources = new Set(
      Object.keys(STATIC_CONTRIBUTION_COMMANDS).map((id) => id.slice(0, id.indexOf(":"))),
    );
    const unmapped = Object.values(known).filter(
      (sourceId) =>
        !hasMapping(DYNAMIC_CONTRIBUTION_COMMANDS, sourceId) && !staticSources.has(sourceId),
    );
    expect(unmapped).toEqual([]);
  });

  it("names only registered commands in the run-time maps", () => {
    const ids = getEvilRuntime().registry.ids();
    const maps = [GIT_ACTION_COMMANDS, AGENT_CONTROL_GROUP_COMMANDS, DYNAMIC_CONTRIBUTION_COMMANDS];
    const unknown = maps
      .flatMap((map) => Object.values(map))
      .flatMap((mapping) => (mapping.command === null ? [] : [mapping.command]))
      .filter((command) => !ids.has(command));
    expect(unknown).toEqual([]);
  });
});

function filesCalling(needle: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
        if (readFileSync(full, "utf8").includes(needle)) {
          out.push(path.relative(SRC, full));
        }
      }
    }
  };
  walk(SRC);
  return out.filter((file) => file !== "command-center/provider.tsx");
}

// --- the keymap's own references ---------------------------------------------------------------

describe("coverage: the keymap", () => {
  it("M-x undo-rewind uses the focused chat's live command and its confirmation", () => {
    const { registry, keymap } = getEvilRuntime();
    const command = registry.get("undo-rewind")!;
    expect(keymap.keyless.has(command.id)).toBe(true);
    const { contributions } = getEvilAppState();
    let calls = 0;
    try {
      updateEvilAppState({ contributions: [] });
      expect(command.when()).toBe(false);
      updateEvilAppState({
        contributions: [
          {
            id: "rewind:host:agent:undo-rewind",
            rank: 0,
            group: "rewind",
            groupRank: 1,
            keywords: [],
            visibility: "query",
            presentation: { kind: "action", title: "Undo rewind" },
            run: () => {
              calls++;
            },
          },
        ],
      });
      expect(command.when()).toBe(true);
      expect(command.run(1)).toBe(true);
      expect(calls).toBe(1);
    } finally {
      updateEvilAppState({ contributions });
    }
  });
  it("lists as keyless only commands that exist", () => {
    const { keymap, registry } = getEvilRuntime();
    expect([...keymap.keyless].filter((id) => !registry.get(id))).toEqual([]);
  });

  it("names only existing commands on the cheatsheet's cards", () => {
    const { registry } = getEvilRuntime();
    const named = CHEATSHEET_CARDS.flatMap((card) => card.entries).flatMap((entry) =>
      entry.kind === "commands" ? entry.commands : [],
    );
    const missing = named.filter((id) => !registry.get(id));
    expect(missing).toEqual([]);
  });

  it("can make every context map active", () => {
    expect(CONTEXT_MAPS.filter((map) => !DETECTED_CONTEXTS.has(map))).toEqual([]);
  });

  it("binds a key in every context map", () => {
    const bound = new Set(getEvilRuntime().bindings.map((binding) => binding.map));
    const empty = CONTEXT_MAPS.filter((map) => !bound.has(map));
    expect(empty).toEqual([]);
  });
});
