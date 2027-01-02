// YPaseo fork: see YPASEO.md. What evil reads from the page: which mode the focused element puts
// the keys in, which region (sidebar, focused split pane, explorer) Normal-mode keys act on, and
// the text box Escape left selected. Regions come from Paseo's stores where they exist (the
// focused pane) and from evil's own tracking otherwise; the DOM has no marker for them.

import { hasActiveOverlay } from "@/keyboard";
import {
  collectAllTabs,
  findPaneById,
  type WorkspaceLayout,
} from "@/stores/workspace-layout-actions";
import { getWorkspacePaneDescriptors } from "@/screens/workspace/workspace-pane-state";
import type { WorkspaceTab } from "@/workspace-tabs/model";
import { useSessionStore } from "@/stores/session-store";
import {
  selectExplorerSidebarPaneId,
  useWorkspaceLayoutStore,
} from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { agentContexts, promptKindFor, type PromptKind } from "../commands/permission-prompt";
import { GLOBAL_MAP, type ContextMapName, type MapName } from "../keymap/keyfile";
import { getEvilAppState } from "./app-state";
import type { EvilMode } from "./machine";
import { useEvilNavStore, type EvilListId } from "./nav-store";
import { useEvilUiStore, type EvilRegion, type RawSurface } from "./store";

const SELECTED_ATTRIBUTE = "data-ypaseo-evil-selected";
const COMPOSER_ROOT = '[data-testid="message-input-root"]';
const TERMINAL_SURFACE = '.xterm, [data-testid="terminal-surface"]';

export function isVisible(element: Element): boolean {
  return element.isConnected && element.getClientRects().length > 0;
}

/** Whether an element takes typed text, which puts evil in Insert mode. */
export function isTextBox(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  if (element.matches("textarea, select")) {
    return true;
  }
  if (element.isContentEditable) {
    return true;
  }
  if (element instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(
      element.type,
    );
  }
  return false;
}

/**
 * Whether element is in a CodeMirror editor with its vim mode on. The vim extension keeps its own
 * cursor layer in the editor's scroller while it is on, in vim's Insert state too (its
 * `cm-vimMode` class goes away there, so it cannot tell).
 */
function hasVimOn(element: Element): boolean {
  const scroller = element.closest(".cm-scroller");
  return scroller?.querySelector(":scope > .cm-vimCursorLayer") != null;
}

function rawSurfaceOf(element: Element | null): RawSurface | null {
  if (!element) {
    return null;
  }
  if (element.closest(TERMINAL_SURFACE)) {
    return "terminal";
  }
  if (hasVimOn(element)) {
    return "editor";
  }
  return element.tagName === "WEBVIEW" ? "web" : null;
}

export interface DetectedMode {
  mode: EvilMode;
  rawSurface: RawSurface | null;
}

/** A picker without a search box or children is a listbox, no dialog, to a screen reader. */
export const STOCK_DIALOG_ROOT =
  '[data-menu-surface="true"], [role="dialog"], [aria-modal="true"], [data-testid="combobox-desktop-container"]';
const EVIL_OWN_SURFACE = '[class^="ev-"], [class*=" ev-"], [data-testid^="ypaseo-evil-"]';

/**
 * The stock menu, dialog, sheet or picker on top, when one is open and shown. A registered
 * overlay with none of these on screen (a sidebar row's hover card, opened by keyboard focus)
 * does not count: it neither traps focus nor takes the keys the :dialog map moves.
 */
export function stockDialogElement(): HTMLElement | null {
  if (!hasActiveOverlay()) {
    return null;
  }
  const open = [...document.querySelectorAll<HTMLElement>(STOCK_DIALOG_ROOT)].filter(
    (element) => isVisible(element) && !element.closest(EVIL_OWN_SURFACE),
  );
  return open.at(-1) ?? null;
}

export function isStockDialogOpen(): boolean {
  return stockDialogElement() !== null;
}

/** The mode the page is in now. Evil's own palette is handled before this is asked. */
export function detectMode(): DetectedMode {
  const active = document.activeElement;
  // A text box inside a stock dialog is Insert as everywhere; the dialog keeps its own Escape.
  if (isStockDialogOpen()) {
    return { mode: isTextBox(active) ? "insert" : "dialog", rawSurface: null };
  }
  const raw = rawSurfaceOf(active);
  if (raw) {
    return { mode: "raw", rawSurface: raw };
  }
  if (isTextBox(active)) {
    return { mode: "insert", rawSurface: null };
  }
  return { mode: "normal", rawSurface: null };
}

/** Whether the composer's `/` or `@` menu is open: it owns Escape before evil does. */
export function isComposerMenuOpen(): boolean {
  const popover = document.querySelector('[data-testid="composer-autocomplete-popover"]');
  return popover !== null && isVisible(popover);
}

// --- regions ---------------------------------------------------------------------------------

interface WorkspaceLayoutView {
  key: string;
  layout: WorkspaceLayout;
  explorerPaneId: string | null;
}

function workspaceLayout(): WorkspaceLayoutView | null {
  const workspace = getEvilAppState().workspace;
  const key = workspace ? buildWorkspaceTabPersistenceKey(workspace) : null;
  if (!key) {
    return null;
  }
  const state = useWorkspaceLayoutStore.getState();
  const layout = state.layoutByWorkspace[key];
  if (!layout) {
    return null;
  }
  return { key, layout, explorerPaneId: selectExplorerSidebarPaneId(state, key) };
}

function paneElement(paneId: string): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    `[data-testid="workspace-pane-${paneId}"]`,
  );
  return [...candidates].find(isVisible) ?? null;
}

export function sidebarElement(): HTMLElement | null {
  const footer = document.querySelector('[data-testid="sidebar-footer"]');
  const root = footer?.parentElement ?? null;
  return root && isVisible(root) ? root : null;
}

export function explorerElement(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    '[data-testid="workspace-explorer-sidebar"]',
  );
  return [...candidates].find(isVisible) ?? null;
}

/** The focused split pane's id when it is not the explorer's. */
function focusedMainPaneId(view: WorkspaceLayoutView): string | null {
  const focused = view.layout.focusedPaneId;
  return focused && focused !== view.explorerPaneId ? focused : null;
}

export function mainElement(): HTMLElement | null {
  const view = workspaceLayout();
  if (!view) {
    return null;
  }
  const focused = focusedMainPaneId(view);
  if (focused) {
    return paneElement(focused);
  }
  const panes = [...document.querySelectorAll<HTMLElement>('[data-testid^="workspace-pane-"]')];
  return panes.find((pane) => isVisible(pane) && !explorerElement()?.contains(pane)) ?? null;
}

export function regionElement(region: EvilRegion): HTMLElement | null {
  if (region === "sidebar") return sidebarElement();
  if (region === "explorer") return explorerElement();
  return mainElement();
}

/** The region an element sits in, or null outside all three. */
export function regionOf(target: EventTarget | null): EvilRegion | null {
  if (!(target instanceof Element)) {
    return null;
  }
  if (sidebarElement()?.contains(target)) return "sidebar";
  if (explorerElement()?.contains(target)) return "explorer";
  if (target.closest('[data-testid^="workspace-pane-"]')) return "main";
  return null;
}

/** The region the focused pane puts keys in when evil has not been told otherwise. */
export function regionFromLayout(current: EvilRegion): EvilRegion {
  const view = workspaceLayout();
  if (!view) {
    return current === "sidebar" ? "sidebar" : "main";
  }
  if (view.layout.focusedPaneId !== null && view.layout.focusedPaneId === view.explorerPaneId) {
    return current === "sidebar" ? "sidebar" : "explorer";
  }
  // The layout store never focuses the explorer's pane, so the explorer region holds while the
  // explorer is shown; a click, a region key or a main-pane focus change moves it.
  if (current === "explorer") {
    return explorerElement() ? "explorer" : "main";
  }
  return current;
}

/** The focused tab of a region's pane, with its workspace key and pane, or null. */
export function focusedTabIn(
  region: EvilRegion,
): { key: string; paneId: string; tab: WorkspaceTab } | null {
  const view = workspaceLayout();
  if (!view || region === "sidebar") {
    return null;
  }
  const paneId = region === "explorer" ? view.explorerPaneId : focusedMainPaneId(view);
  const pane = paneId ? findPaneById(view.layout.root, paneId) : null;
  const tabId = pane?.focusedTabId ?? null;
  const tab = tabId ? collectAllTabs(view.layout.root).find((t) => t.tabId === tabId) : null;
  return paneId && tab ? { key: view.key, paneId, tab } : null;
}

/**
 * How many tabs the focused pane has, in the list the stock "tab by number" and "next tab"
 * actions index (workspace-screen.tsx), or null with no workspace shown.
 */
export function focusedPaneTabCount(): number | null {
  const view = workspaceLayout();
  if (!view) {
    return null;
  }
  return getWorkspacePaneDescriptors({
    layout: view.layout,
    tabs: collectAllTabs(view.layout.root),
  }).length;
}

/** Every tab of the shown workspace, pane by pane, with the workspace key. */
export function shownWorkspaceTabs(): { key: string; tabs: WorkspaceTab[] } | null {
  const view = workspaceLayout();
  return view ? { key: view.key, tabs: collectAllTabs(view.layout.root) } : null;
}

/** The kind of the tab shown in a region's pane ("agent", "terminal", ...), or null. */
export function tabKindIn(region: EvilRegion): string | null {
  return focusedTabIn(region)?.tab.target.kind ?? null;
}

/** Which pane and tab have focus in the shown workspace; changes when either moves. */
export function focusedTabSignature(): string {
  const view = workspaceLayout();
  if (!view) {
    return "";
  }
  const paneId = view.layout.focusedPaneId;
  const pane = paneId ? findPaneById(view.layout.root, paneId) : null;
  return `${view.key}|${paneId ?? ""}|${pane?.focusedTabId ?? ""}`;
}

/** Focuses a split pane the way a click does, through the layout store. */
export function focusRegionPane(region: Exclude<EvilRegion, "sidebar">): boolean {
  const view = workspaceLayout();
  if (!view) {
    return false;
  }
  if (region === "explorer") {
    // focusPane refuses the explorer's pane; the region alone carries it.
    return view.explorerPaneId !== null && explorerElement() !== null;
  }
  const main = focusedMainPaneId(view) ?? firstMainPaneId(view);
  if (!main) {
    return false;
  }
  useWorkspaceLayoutStore.getState().focusPane(view.key, main);
  return true;
}

function firstMainPaneId(view: WorkspaceLayoutView): string | null {
  const element = mainElement();
  const testId = element?.getAttribute("data-testid") ?? "";
  const id = testId.replace(/^workspace-pane-/, "");
  return id && id !== view.explorerPaneId ? id : null;
}

/** Every visible split pane id outside the explorer, in document order, and the focused one. */
export function mainPaneIds(): { ids: string[]; focused: string | null; key: string } | null {
  const view = workspaceLayout();
  if (!view) {
    return null;
  }
  const explorer = explorerElement();
  const ids = [...document.querySelectorAll<HTMLElement>('[data-testid^="workspace-pane-"]')]
    .filter((pane) => isVisible(pane) && !explorer?.contains(pane))
    .map((pane) => (pane.getAttribute("data-testid") ?? "").replace(/^workspace-pane-/, ""));
  return { ids, focused: focusedMainPaneId(view), key: view.key };
}

const CONTEXT_BY_TAB_KIND: Readonly<Record<string, ContextMapName>> = {
  agent: "agent",
  provider_subagent: "agent",
  terminal: "terminal-tab",
  browser: "browser-tab",
  file: "file-tab",
};

/** The list with evil's cursor in a region: sidebar rows, the file tree, the changed files. */
export function listIdFor(region: EvilRegion, tabKind: string | null): EvilListId | null {
  if (region === "sidebar") return sidebarElement() ? "sidebar" : null;
  if (tabKind === "files") return "tree";
  if (tabKind === "changes_tree") return "changes";
  return null;
}

const ROW_CONTEXT: Readonly<Record<EvilListId, ContextMapName>> = {
  sidebar: "workspace-row",
  tree: "tree-row",
  changes: "changes-row",
};

/** Every context map contextsFor can return; the coverage test checks no map is left out. */
export const DETECTED_CONTEXTS: ReadonlySet<ContextMapName> = new Set<ContextMapName>([
  "settings",
  ...Object.values(ROW_CONTEXT),
  ...Object.values(CONTEXT_BY_TAB_KIND),
  ...agentContexts("permission"),
  ...agentContexts("question"),
]);

/** The agent shown in the region's focused tab, or null. */
function focusedAgentId(region: EvilRegion): string | null {
  const target = focusedTabIn(region)?.tab.target;
  return target?.kind === "agent" ? target.agentId : null;
}

/** The pending permission or question of the agent in the region's focused tab, if any. */
export function focusedPrompt(region: EvilRegion): PromptKind | null {
  const serverId = getEvilAppState().workspace?.serverId ?? null;
  if (!serverId) {
    return null;
  }
  const pending = useSessionStore.getState().sessions[serverId]?.pendingPermissions ?? null;
  return promptKindFor(pending?.values() ?? null, focusedAgentId(region));
}

/** The context maps for what is open in the region, most specific first: the row under the list
 * cursor, else the focused tab (a pending permission or question above its agent map). */
export function contextsFor(region: EvilRegion, tabKind: string | null): ContextMapName[] {
  if (getEvilAppState().pathname.startsWith("/settings")) {
    return ["settings"];
  }
  const list = listIdFor(region, tabKind);
  const cursor = useEvilNavStore.getState().cursor;
  if (list && cursor?.list === list) {
    return [ROW_CONTEXT[list]];
  }
  if (region === "sidebar" || tabKind === null) {
    return [];
  }
  if (tabKind === "agent") {
    return agentContexts(focusedPrompt(region));
  }
  const context = CONTEXT_BY_TAB_KIND[tabKind];
  return context ? [context] : [];
}

/** The mode and region maps for a mode, most specific first, :global last in every mode. */
export function stackFor(mode: EvilMode, region: EvilRegion, tabKind: string | null): MapName[] {
  return [...modeStack(mode, region, tabKind), GLOBAL_MAP];
}

function modeStack(mode: EvilMode, region: EvilRegion, tabKind: string | null): MapName[] {
  if (mode === "insert") return ["insert"];
  if (mode === "raw") return ["raw"];
  if (mode === "dialog") return ["dialog"];
  if (region === "sidebar") return ["sidebar", "normal"];
  if (region === "main" && (tabKind === "agent" || tabKind === "provider_subagent")) {
    return ["chat", "normal"];
  }
  if (tabKind === "files") return ["tree", "page", "normal"];
  if (tabKind === "changes_tree") return ["changes", "page", "normal"];
  return ["page", "normal"];
}

// --- the selected text box -------------------------------------------------------------------

let selectedBox: HTMLElement | null = null;
/** What carries its outline. Kept, because a box that left the page no longer finds its root. */
let outlinedElement: HTMLElement | null = null;

/** Where a selected box's outline is drawn: the composer or raw surface around a hidden input. */
const OUTLINE_ROOT = `${COMPOSER_ROOT}, ${TERMINAL_SURFACE}, .cm-editor`;

function outlineTarget(box: HTMLElement): HTMLElement {
  const root = box.closest(OUTLINE_ROOT);
  return root instanceof HTMLElement ? root : box;
}

/** Marks the text box Escape left (null: none). It keeps a dashed outline until cleared. */
export function selectBox(box: HTMLElement | null): void {
  if (selectedBox === box) {
    return;
  }
  outlinedElement?.removeAttribute(SELECTED_ATTRIBUTE);
  selectedBox = box;
  outlinedElement = box ? outlineTarget(box) : null;
  outlinedElement?.setAttribute(SELECTED_ATTRIBUTE, "true");
  useEvilUiStore.setState({ hasSelectedBox: box !== null });
}

/** The selected text box, while it is on screen and enabled. */
export function selectedTextBox(): HTMLElement | null {
  if (selectedBox && !selectedBox.isConnected) {
    selectBox(null);
  }
  if (!selectedBox || !isVisible(selectedBox) || selectedBox.matches(":disabled")) {
    return null;
  }
  return selectedBox;
}

/** Leaves the text box for Normal mode and keeps it selected for `i`. */
export function leaveTextBox(box: HTMLElement): void {
  box.blur();
  selectBox(box);
}

export const EVIL_SELECTED_ATTRIBUTE = SELECTED_ATTRIBUTE;
