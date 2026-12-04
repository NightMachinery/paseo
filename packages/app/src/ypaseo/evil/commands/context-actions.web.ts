// YPaseo fork: see YPASEO.md. Commands for what is open in the focused pane, mostly reached through
// the localleader: the focused tab's own menu and its items (a file tab's path, reveal and open
// with), a browser tab's navigation, Settings' sections, and the tab switcher (SPC , and SPC b b).
// Each runs the stock handler: a layout store action, the surface's own key, or the item the
// stock menu or toolbar would press.
import type { CommandCenterContribution } from "@/command-center/contributions";
import { useBrowserStore } from "@/desktop/browser/store";
import { i18n } from "@/i18n/i18next";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { openExternalUrl } from "@/utils/open-external-url";
import { buildDeterministicWorkspaceTabId } from "@/workspace-tabs/identity";
import type { WorkspaceTab } from "@/workspace-tabs/model";
import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import { focusedTabIn, isVisible, mainElement, shownWorkspaceTabs } from "../engine/focus.web";
import { openPalette } from "../engine/palette.web";
import { showEvilFeedback, useEvilUiStore } from "../engine/store";
import {
  pressMenuItem,
  primaryChord,
  sendKeyTo,
  visibleButtonNamed,
  visibleTestId,
} from "./dom-actions.web";
import { openContextMenuAt } from "./list-adapters.web";
import type { EvilCommandDefinition } from "./registry";
import { dispatchAction } from "./stock";

export const CONTEXT_ACTION_TEXT = {
  copiedUrl: "Copied the page's address",
  noUrl: "This browser tab has no address yet",
  current: "current",
} as const;

// --- the focused tab ---------------------------------------------------------------------------

function focusedTab(): { key: string; paneId: string; tab: WorkspaceTab } | null {
  const region = useEvilUiStore.getState().region;
  return focusedTabIn(region === "sidebar" ? "main" : region);
}

/** The test id of a tab's chip in the tab bar. */
function chipTestId(tab: WorkspaceTab): string {
  const identity =
    tab.target.kind === "new_tab" ? tab.tabId : buildDeterministicWorkspaceTabId(tab.target);
  return `workspace-tab-${identity}`;
}

function focusedChip(): { tab: WorkspaceTab; chip: HTMLElement } | null {
  const at = focusedTab();
  const chip = at ? visibleTestId([chipTestId(at.tab)]) : null;
  return at && chip ? { tab: at.tab, chip } : null;
}

/** SPC b m, , m: the focused tab's context menu, as a right click on its chip opens it. */
function tabMenu(): boolean {
  const at = focusedChip();
  if (!at) {
    return false;
  }
  openContextMenuAt(at.chip);
  return true;
}

/** Presses an item of the focused tab's context menu ("copy-relative-path", "open-in-default-app"). */
function tabMenuItem(item: string): boolean {
  const at = focusedChip();
  if (!at) {
    return false;
  }
  const base = `workspace-tab-context-${at.tab.tabId}`;
  return pressMenuItem({ trigger: at.chip, open: "context", items: [`${base}-${item}`] });
}

function hasTabKind(kind: string): () => boolean {
  return () => isWorkspaceShown() && focusedTab()?.tab.target.kind === kind;
}

// --- the tab switcher ----------------------------------------------------------------------------

const TAB_KIND_NAMES: Readonly<Record<string, string>> = {
  agent: "agent",
  provider_subagent: "subagent",
  terminal: "terminal",
  browser: "browser",
  file: "file",
  files: "files",
  changes_tree: "changes",
  pull_request: "pull request",
  draft: "draft",
  new_tab: "new tab",
  setup: "setup",
  commit_diff: "commit",
  working_diff: "diff",
};

function tabLabel(tab: WorkspaceTab): string {
  const chip = visibleTestId([chipTestId(tab)]);
  const named = chip?.getAttribute("aria-label")?.trim() || chip?.textContent?.trim();
  return named || (TAB_KIND_NAMES[tab.target.kind] ?? tab.target.kind);
}

/** One tab as a palette entry; picking it focuses the tab (and its pane) as a click does. */
function tabEntry(key: string, tab: WorkspaceTab, current: boolean): CommandCenterContribution {
  const kind = TAB_KIND_NAMES[tab.target.kind] ?? tab.target.kind;
  const title = tabLabel(tab);
  // A tab named only by its kind (the explorer's files and changes) needs no subtitle saying so.
  const subtitle = title === kind ? "" : kind;
  return {
    id: `tab:${tab.tabId}`,
    group: "tabs",
    groupRank: 0,
    rank: 0,
    keywords: [kind],
    visibility: "always",
    run: () => useWorkspaceLayoutStore.getState().focusTab(key, tab.tabId),
    presentation: {
      kind: "action",
      title,
      subtitle: current
        ? [subtitle, CONTEXT_ACTION_TEXT.current].filter(Boolean).join(" · ")
        : subtitle,
    },
  };
}

/** SPC , and SPC b b: pick one of the workspace's tabs by name. */
function switchTab(): boolean {
  const shown = shownWorkspaceTabs();
  if (!shown || shown.tabs.length === 0) {
    return false;
  }
  const current = focusedTab()?.tab.tabId ?? null;
  const entries = shown.tabs.map((tab) => tabEntry(shown.key, tab, tab.tabId === current));
  openPalette({ purpose: "tab", count: null, entries });
  return true;
}

// --- a browser tab -------------------------------------------------------------------------------

function browserId(): string | null {
  const target = focusedTab()?.tab.target;
  return target?.kind === "browser" ? target.browserId : null;
}

function browserUrl(): string | null {
  const id = browserId();
  const url = id ? useBrowserStore.getState().browsersById[id]?.url : null;
  return url?.trim() ? url : null;
}

/** The browser toolbar's own button (back, forward), found by its label in the focused pane. */
function pressBrowserControl(control: "back" | "forward"): boolean {
  const label = i18n.t(`workspace.browser.controls.${control}`);
  const button = visibleButtonNamed(label, mainElement());
  if (!button || button.getAttribute("aria-disabled") === "true") {
    return false;
  }
  button.click();
  return true;
}

/** The browser pane listens for Cmd/Ctrl+L (address bar) and Cmd/Ctrl+R (reload). */
function browserKey(letter: "l" | "r"): boolean {
  return sendKeyTo(window, primaryChord(letter));
}

function copyUrl(): boolean {
  const url = browserUrl();
  if (!url) {
    showEvilFeedback(CONTEXT_ACTION_TEXT.noUrl);
    return true;
  }
  void copyToClipboard(url).then(() => showEvilFeedback(CONTEXT_ACTION_TEXT.copiedUrl));
  return true;
}

function openUrlOutside(): boolean {
  const url = browserUrl();
  if (!url) {
    showEvilFeedback(CONTEXT_ACTION_TEXT.noUrl);
    return true;
  }
  void openExternalUrl(url);
  return true;
}

// --- Settings ------------------------------------------------------------------------------------

const SETTINGS_SECTION =
  '[data-testid^="settings-section-"], [data-testid^="settings-host-section-"]';

function onSettings(): boolean {
  return getEvilAppState().pathname.startsWith("/settings");
}

function settingsSections(): HTMLElement[] {
  const sidebar = visibleTestId(["settings-sidebar"]);
  return sidebar
    ? [...sidebar.querySelectorAll<HTMLElement>(SETTINGS_SECTION)].filter(isVisible)
    : [];
}

/** , j and , k on Settings: the next or previous section in its sidebar, as a click opens it. */
function stepSection(by: 1 | -1, count: number): boolean {
  const sections = settingsSections();
  if (sections.length === 0) {
    return false;
  }
  const at = sections.findIndex((s) => s.getAttribute("aria-selected") === "true");
  let from = at;
  if (at < 0) {
    from = by > 0 ? -1 : sections.length;
  }
  const next = Math.max(0, Math.min(sections.length - 1, from + by * count));
  sections[next].click();
  return true;
}

const FIRST_CONTROL =
  'input:not([type=hidden]):not([disabled]), textarea:not([disabled]), [role="switch"], ' +
  '[role="checkbox"], [role="radio"], button:not([disabled]), [role="button"], select';

/** , / and , i on Settings: the page's search box, or else its first control. */
function focusSettingsControl(): boolean {
  const pane = visibleTestId(["settings-detail-pane", "settings-detail-scroll-body"]);
  if (!pane) {
    return false;
  }
  const controls = [...pane.querySelectorAll<HTMLElement>(FIRST_CONTROL)].filter(isVisible);
  const search = controls.find(
    (c) => c instanceof HTMLInputElement && (c.type === "search" || /search/i.test(c.placeholder)),
  );
  const target = search ?? controls[0];
  if (!target) {
    return false;
  }
  target.focus();
  target.scrollIntoView({ block: "nearest" });
  return true;
}

// --- the commands --------------------------------------------------------------------------------

const BROWSER = { when: hasTabKind("browser"), need: "a browser tab focused (desktop app)" };
const FILE = { when: hasTabKind("file"), need: "a file tab focused" };
const SETTINGS = { when: onSettings, need: "Settings open (g s)" };

export const CONTEXT_ACTION_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "tab-switch",
    label: "Switch to a tab by name",
    aliases: ["buffer", "tabs"],
    when: isWorkspaceShown,
    need: "an open workspace",
    run: switchTab,
  },
  {
    id: "tab-menu",
    label: "The tab's menu",
    aliases: ["right click", "context menu"],
    when: isWorkspaceShown,
    need: "a tab in the focused pane",
    run: tabMenu,
  },
  // A browser tab.
  { id: "browser-reload", label: "Reload the page", ...BROWSER, run: () => browserKey("r") },
  {
    id: "browser-back",
    label: "Back a page",
    ...BROWSER,
    need: "a browser tab with a page to go back to",
    repeatable: true,
    run: () => pressBrowserControl("back"),
  },
  {
    id: "browser-forward",
    label: "Forward a page",
    ...BROWSER,
    need: "a browser tab with a page to go forward to",
    repeatable: true,
    run: () => pressBrowserControl("forward"),
  },
  {
    id: "browser-address",
    label: "To the address bar",
    aliases: ["url", "location"],
    ...BROWSER,
    run: () => browserKey("l"),
  },
  { id: "browser-copy-url", label: "Copy the page's address", ...BROWSER, run: copyUrl },
  {
    id: "browser-open-outside",
    label: "Open the page in the system browser",
    aliases: ["external"],
    ...BROWSER,
    run: openUrlOutside,
  },
  // A file tab.
  {
    id: "file-copy-path",
    label: "Copy the file's path",
    ...FILE,
    run: () => dispatchAction({ id: "workspace.tab.copy-file-path", scope: "workspace" }),
  },
  {
    id: "file-copy-relative-path",
    label: "Copy the file's relative path",
    ...FILE,
    run: () => tabMenuItem("copy-relative-path"),
  },
  {
    id: "file-open-outside",
    label: "Open the file in its default app",
    aliases: ["editor", "external"],
    ...FILE,
    need: "a file tab focused, in the desktop app",
    run: () => tabMenuItem("open-in-default-app"),
  },
  {
    id: "file-reveal-outside",
    label: "Show the file in the file manager",
    aliases: ["finder"],
    ...FILE,
    need: "a file tab focused, in the desktop app",
    run: () => tabMenuItem("reveal-in-file-manager"),
  },
  // Settings.
  {
    id: "settings-section-next",
    label: "Next Settings section",
    ...SETTINGS,
    repeatable: true,
    run: (count) => stepSection(1, count),
  },
  {
    id: "settings-section-prev",
    label: "Previous Settings section",
    ...SETTINGS,
    repeatable: true,
    run: (count) => stepSection(-1, count),
  },
  {
    id: "settings-focus",
    label: "To the page's search or first control",
    ...SETTINGS,
    run: focusSettingsControl,
  },
];
