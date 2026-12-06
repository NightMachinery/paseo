// YPaseo fork: see YPASEO.md. Evil's list cursor in the three lists Paseo gives no keyboard path:
// the sidebar's workspace rows, the file tree and the changed files. One adapter per list finds
// its rows in the DOM by test id; list-motion.ts does the moving. The cursor is evil's own (a
// ring, ui/cursor-ring.web.tsx): moving it never activates a row; RET, l and o click it, m opens
// its context menu, and the localleader keys run items of that menu.
//
// The file tree and the changed files are virtualized FlatLists. The cursor is kept by a key
// built from each row's name and its ancestors' names (indentation gives the nesting), and a
// motion past the last rendered row scrolls the list so the next rows render, then continues.

import {
  explorerElement,
  isVisible,
  listIdFor,
  mainElement,
  sidebarElement,
  tabKindIn,
} from "../engine/focus.web";
import { useEvilNavStore, type EvilListCursor, type EvilListId } from "../engine/nav-store";
import { showEvilFeedback, useEvilUiStore } from "../engine/store";
import {
  cursorStart,
  moveCursor,
  resolveCursor,
  type ListMotion,
  type ListSnapshot,
} from "./list-motion";
import type { EvilCommandDefinition } from "./registry";

export interface EvilListAdapter {
  id: EvilListId;
  /** The rendered rows, in the order shown. */
  items(): HTMLElement[];
  /** What scrolls the rows. */
  scroller(): HTMLElement | null;
  /** One stable key per row (the brief's key(el), computed for all rows at once because a tree
   * row's key needs its ancestors). */
  keys(items: readonly HTMLElement[]): string[];
  /** A section id per row: `}` and `{` jump between sections. */
  sections(items: readonly HTMLElement[], keys: readonly string[]): string[];
  /** The row that is active in the app (the open workspace, the selected file), or -1. */
  active(items: readonly HTMLElement[]): number;
  /** The test id prefix of the row's context menu items, or null. */
  menuPrefix(row: HTMLElement): string | null;
}

function testIdOf(element: Element): string {
  return element.getAttribute("data-testid") ?? "";
}

function visibleIn(root: ParentNode | null, selector: string): HTMLElement[] {
  if (!root) {
    return [];
  }
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(isVisible);
}

function activeIndex(items: readonly HTMLElement[]): number {
  return items.findIndex((item) => item.getAttribute("aria-selected") === "true");
}

// --- the sidebar ------------------------------------------------------------------------------

const SIDEBAR_ROW = '[data-testid^="sidebar-workspace-row-"]';
const SIDEBAR_SECTION =
  '[data-testid^="sidebar-project-row-"], [data-testid="sidebar-pinned-section-header"], ' +
  '[data-testid^="sidebar-status-group-"]';
const NOT_A_SECTION = /^sidebar-status-group-(rows|show-more)-/;

function sidebarRows(): HTMLElement[] {
  const rows = visibleIn(sidebarElement(), SIDEBAR_ROW);
  // A row's own parts never carry this prefix today; skip any that would, to keep one per row.
  return rows.filter((row) => !rows.some((other) => other !== row && other.contains(row)));
}

const SIDEBAR_ADAPTER: EvilListAdapter = {
  id: "sidebar",
  items: sidebarRows,
  scroller: () => (sidebarRows()[0] ? scrollParent(sidebarRows()[0]) : null),
  keys: (items) => items.map(testIdOf),
  sections(items) {
    // Rows and section headers in document order: a header starts a new section.
    const root = sidebarElement();
    const marks = root
      ? [...root.querySelectorAll<HTMLElement>(`${SIDEBAR_ROW}, ${SIDEBAR_SECTION}`)]
      : [];
    const sectionOf = new Map<HTMLElement, string>();
    let section = "top";
    for (const mark of marks) {
      const id = testIdOf(mark);
      if (id.startsWith("sidebar-workspace-row-")) {
        sectionOf.set(mark, section);
      } else if (!NOT_A_SECTION.test(id)) {
        section = id;
      }
    }
    return items.map((item) => sectionOf.get(item) ?? "top");
  },
  active: activeIndex,
  menuPrefix: () => "sidebar-workspace-menu-",
};

// --- the file tree and the changed files ------------------------------------------------------

function listRoot(testId: string): HTMLElement | null {
  const region = useEvilUiStore.getState().region;
  const scope = region === "explorer" ? explorerElement() : mainElement();
  return visibleIn(scope ?? document, `[data-testid="${testId}"]`)[0] ?? null;
}

function indentOf(row: HTMLElement): number {
  return parseFloat(getComputedStyle(row).paddingLeft) || 0;
}

function nameOf(row: HTMLElement): string {
  const name = row.querySelector('[data-testid$="-name"]');
  return (name?.textContent ?? row.textContent ?? "").trim();
}

/** Paths from indentation: each row's ancestors are the nearest rows above it indented less. */
function treeKeys(items: readonly HTMLElement[]): string[] {
  const stack: { indent: number; name: string }[] = [];
  return items.map((row) => {
    const indent = indentOf(row);
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const name = nameOf(row);
    const path = [...stack.map((entry) => entry.name), name].join("/");
    stack.push({ indent, name });
    return path;
  });
}

/** Sections in a tree are its top-level entries. */
function topLevelSections(_items: readonly HTMLElement[], keys: readonly string[]): string[] {
  return keys.map((key) => key.split("/")[0] ?? key);
}

const TREE_ROW = /^file-explorer-row-\d+$/;

const TREE_ADAPTER: EvilListAdapter = {
  id: "tree",
  items: () =>
    visibleIn(listRoot("file-explorer-tree-scroll"), '[data-testid^="file-explorer-row-"]').filter(
      (row) => TREE_ROW.test(testIdOf(row)),
    ),
  scroller: () => listRoot("file-explorer-tree-scroll"),
  keys: treeKeys,
  sections: topLevelSections,
  active: activeIndex,
  menuPrefix: (row) => `${testIdOf(row)}-`,
};

const CHANGES_ROW = /^(diff-folder-.+|diff-tree-file-\d+)-toggle$/;

const CHANGES_ADAPTER: EvilListAdapter = {
  id: "changes",
  items: () =>
    visibleIn(listRoot("changes-file-tree"), '[data-testid$="-toggle"]').filter((row) =>
      CHANGES_ROW.test(testIdOf(row)),
    ),
  scroller: () => listRoot("changes-file-tree"),
  keys: treeKeys,
  sections: topLevelSections,
  active: activeIndex,
  menuPrefix: (row) => `${testIdOf(row).replace(/-toggle$/, "")}-`,
};

const ADAPTERS: Readonly<Record<EvilListId, EvilListAdapter>> = {
  sidebar: SIDEBAR_ADAPTER,
  tree: TREE_ADAPTER,
  changes: CHANGES_ADAPTER,
};

export function listAdapter(id: EvilListId): EvilListAdapter {
  return ADAPTERS[id];
}

/** The list Normal-mode keys move in now: the sidebar, or a Files or Changes tab in focus. */
export function currentListId(): EvilListId | null {
  const { region, tabKind } = useEvilUiStore.getState();
  return listIdFor(region, tabKind);
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  let at = element.parentElement;
  while (at) {
    const overflow = getComputedStyle(at).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && at.scrollHeight > at.clientHeight) {
      return at;
    }
    at = at.parentElement;
  }
  return null;
}

// --- the cursor --------------------------------------------------------------------------------

interface ListView {
  adapter: EvilListAdapter;
  items: HTMLElement[];
  snapshot: ListSnapshot;
}

function viewOf(id: EvilListId): ListView {
  const adapter = listAdapter(id);
  const items = adapter.items();
  const keys = adapter.keys(items);
  return { adapter, items, snapshot: { keys, sections: adapter.sections(items, keys) } };
}

function cursorFor(id: EvilListId): EvilListCursor | null {
  const cursor = useEvilNavStore.getState().cursor;
  return cursor?.list === id ? cursor : null;
}

/** The row under the cursor, while it is rendered. */
export function cursorRow(): { row: HTMLElement; view: ListView; index: number } | null {
  const cursor = useEvilNavStore.getState().cursor;
  if (!cursor || cursor.list !== currentListId()) {
    return null;
  }
  const view = viewOf(cursor.list);
  const index = view.snapshot.keys.indexOf(cursor.key);
  return index >= 0 ? { row: view.items[index], view, index } : null;
}

function placeCursor(view: ListView, index: number, scroll = true): void {
  const key = view.snapshot.keys[index];
  if (key === undefined) {
    return;
  }
  useEvilNavStore.setState({ cursor: { list: view.adapter.id, key, index } });
  useEvilUiStore.setState({ listPosition: { index, total: view.items.length } });
  if (scroll) {
    view.items[index]?.scrollIntoView({ block: "nearest" });
  }
}

/** Clears the cursor; true when there was one (a rung of the escape ladder). */
export function clearListCursor(): boolean {
  if (!useEvilNavStore.getState().cursor) {
    return false;
  }
  useEvilNavStore.setState({ cursor: null });
  useEvilUiStore.setState({ listPosition: null });
  return true;
}

/**
 * Puts the cursor where a list gaining its region puts it: on the active row (else its first row),
 * scrolled into view. When a pointer press gave the list its region, `pressed` is what the press
 * landed on: the cursor goes to the pressed row (else the active row) and the list does not scroll,
 * so the row stays under the pointer until the release and the click lands (list-motion.ts
 * cursorStart).
 */
export function startCursor(id: EvilListId, pressed?: Element | null): boolean {
  const view = viewOf(id);
  if (view.items.length === 0) {
    return false;
  }
  const active = view.adapter.active(view.items);
  const start = cursorStart(
    active,
    pressed === undefined
      ? { kind: "key" }
      : {
          kind: "press",
          pressed: pressed ? view.items.findIndex((item) => item.contains(pressed)) : -1,
        },
  );
  placeCursor(view, start.index, start.scroll);
  return true;
}

/**
 * M-1, M-3, SPC w 1 and SPC w 3: the cursor on the region's active row, also when the region was
 * already chosen (ESC had dropped the cursor, or a tab switch left none). At once, so a key typed
 * right after (M-1 m) finds it, and again a frame later for a list that renders late.
 */
export function ensureListCursor(): void {
  const place = () => {
    const { region } = useEvilUiStore.getState();
    const id = listIdFor(region, tabKindIn(region));
    if (id && useEvilNavStore.getState().cursor?.list !== id) {
      startCursor(id);
    }
  };
  place();
  requestAnimationFrame(place);
}

function halfPage(view: ListView): number {
  const scroller = view.adapter.scroller();
  const rowHeight = view.items[0]?.getBoundingClientRect().height ?? 0;
  if (!scroller || rowHeight <= 0) {
    return 5;
  }
  return Math.max(1, Math.floor(scroller.clientHeight / rowHeight / 2));
}

// A motion past the rendered rows of a virtualized list scrolls, waits for the rows to render and
// carries on. A newer motion abandons the old one.
let motionGeneration = 0;
const MAX_RENDER_WAITS = 12;

function afterRender(run: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(run));
}

function canScroll(scroller: HTMLElement | null, down: boolean): boolean {
  if (!scroller) {
    return false;
  }
  return down
    ? scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
    : scroller.scrollTop > 0;
}

function continueMotion(input: {
  id: EvilListId;
  motion: ListMotion;
  remaining: number;
  generation: number;
  waits: number;
}): void {
  const { id, motion, generation, waits } = input;
  const down = motion === "down" || motion === "half-down" || motion === "last";
  const scroller = listAdapter(id).scroller();
  if (!canScroll(scroller, down) || waits >= MAX_RENDER_WAITS || !scroller) {
    return;
  }
  const lastKey = viewOf(id).snapshot.keys.at(down ? -1 : 0);
  if (motion === "last" || motion === "first") {
    scroller.scrollTop = down ? scroller.scrollHeight : 0;
  } else {
    scroller.scrollTop += (down ? 1 : -1) * scroller.clientHeight * 0.5;
  }
  afterRender(() => {
    if (generation !== motionGeneration) {
      return;
    }
    const view = viewOf(id);
    const from = resolveCursor(view.snapshot, cursorFor(id));
    if (motion === "last" || motion === "first") {
      placeCursor(view, motion === "last" ? view.items.length - 1 : 0);
      if (view.snapshot.keys.at(down ? -1 : 0) !== lastKey) {
        continueMotion({ ...input, waits: waits + 1 });
      }
      return;
    }
    const target = moveCursor({
      list: view.snapshot,
      from,
      motion: down ? "down" : "up",
      count: input.remaining,
      halfPage: 1,
    });
    placeCursor(view, target);
    const moved = Math.abs(target - from);
    if (moved < input.remaining) {
      continueMotion({ ...input, remaining: input.remaining - moved, waits: waits + 1 });
    }
  });
}

/** How many rows a motion means to move (0 for the ends and sections). */
function rowsWanted(kind: ListMotion, count: number, half: number): number {
  if (kind === "down" || kind === "up") return count;
  if (kind === "half-down" || kind === "half-up") return count * half;
  return 0;
}

/** What a motion continues as once more rows have rendered: half pages go on row by row. */
const ROW_MOTION: Readonly<Record<ListMotion, ListMotion>> = {
  down: "down",
  up: "up",
  first: "first",
  last: "last",
  "half-down": "down",
  "half-up": "up",
  "section-next": "section-next",
  "section-prev": "section-prev",
};

function moveInList(kind: ListMotion, count: number): boolean {
  const id = currentListId();
  if (!id) {
    return false;
  }
  motionGeneration += 1;
  const view = viewOf(id);
  if (view.items.length === 0) {
    return false;
  }
  const from = resolveCursor(view.snapshot, cursorFor(id));
  const startFrom = from < 0 ? view.adapter.active(view.items) : from;
  const half = halfPage(view);
  const target = moveCursor({
    list: view.snapshot,
    from: startFrom,
    motion: kind,
    count,
    halfPage: half,
  });
  placeCursor(view, target);
  const virtualized = id !== "sidebar";
  if (!virtualized) {
    return true;
  }
  const wanted = rowsWanted(kind, count, half);
  const moved = startFrom < 0 ? 0 : Math.abs(target - startFrom);
  const edge = target === 0 || target === view.items.length - 1;
  if (edge && (kind === "first" || kind === "last" || moved < wanted)) {
    continueMotion({
      id,
      motion: ROW_MOTION[kind],
      remaining: wanted - moved,
      generation: motionGeneration,
      waits: 0,
    });
  }
  return true;
}

// --- acting on the row -------------------------------------------------------------------------

function centreOf(element: HTMLElement): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Opens an element's context menu the only way Paseo's menus open: a contextmenu event. */
export function openContextMenuAt(element: HTMLElement): void {
  const { x, y } = centreOf(element);
  element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 2,
      buttons: 2,
      view: window,
    }),
  );
}

/** Calls find each frame until it returns an element (then clicks it) or gives up. */
export function clickWhenShown(find: () => HTMLElement | null, onMissing: () => void, frames = 30) {
  const found = find();
  if (found) {
    found.click();
    return;
  }
  if (frames <= 0) {
    onMissing();
    return;
  }
  requestAnimationFrame(() => clickWhenShown(find, onMissing, frames - 1));
}

export function closeOpenMenu(): void {
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
}

function workspaceKeyOf(row: HTMLElement): string {
  return testIdOf(row).replace(/^sidebar-workspace-row-/, "");
}

/** The test ids a row's context menu item can have, by menu: the sidebar's items end in the
 * workspace key; the file menus' items are the row's test id and the action key. */
function menuItemIds(adapter: EvilListAdapter, row: HTMLElement, actions: readonly string[]) {
  const prefix = adapter.menuPrefix(row);
  if (!prefix) {
    return [];
  }
  if (adapter.id === "sidebar") {
    return actions.map((action) => `${prefix}${action}-${workspaceKeyOf(row)}`);
  }
  return actions.map((action) => `${prefix}${action}`);
}

export const ROW_ACTION_TEXT = {
  notOffered: "That action is not in this row's menu",
  noCursor: "a row under the cursor (j and k in the sidebar, files or changes)",
  noList: "a list here: the sidebar, the file tree or the changed files",
} as const;

/** Runs an item of the cursor row's context menu: opens the menu and clicks the first of the
 * given actions it offers. `actions` per list; a list without an entry does not offer it. */
function runRowMenuItem(actions: Partial<Readonly<Record<EvilListId, readonly string[]>>>) {
  const at = cursorRow();
  if (!at) {
    return false;
  }
  const wanted = actions[at.view.adapter.id];
  if (!wanted) {
    showEvilFeedback(ROW_ACTION_TEXT.notOffered);
    return true;
  }
  const ids = menuItemIds(at.view.adapter, at.row, wanted);
  openContextMenuAt(at.row);
  clickWhenShown(
    () => {
      for (const id of ids) {
        const item = visibleIn(document, `[data-testid="${id}"]`)[0];
        if (item) return item;
      }
      return null;
    },
    () => {
      closeOpenMenu();
      showEvilFeedback(ROW_ACTION_TEXT.notOffered);
    },
  );
  return true;
}

function openRow(): boolean {
  const at = cursorRow();
  if (!at) {
    return false;
  }
  at.row.click();
  return true;
}

function rowMenu(): boolean {
  const at = cursorRow();
  if (!at) {
    return false;
  }
  openContextMenuAt(at.row);
  return true;
}

/** Whether the row after the cursor is indented deeper: the cursor is on an open folder. */
function childAfter(at: { view: ListView; index: number }): HTMLElement | null {
  const next = at.view.items[at.index + 1];
  const row = at.view.items[at.index];
  return next && row && indentOf(next) > indentOf(row) ? next : null;
}

/** Tree `l`: into an open folder, else click (expands a folder, opens a file). */
function expandRow(): boolean {
  const at = cursorRow();
  if (!at) {
    return false;
  }
  if (childAfter(at)) {
    placeCursor(at.view, at.index + 1);
    return true;
  }
  at.row.click();
  return true;
}

/** Tree `h`: close an open folder, else go to the parent folder. */
function collapseRow(): boolean {
  const at = cursorRow();
  if (!at) {
    return false;
  }
  if (childAfter(at)) {
    at.row.click();
    return true;
  }
  const indent = indentOf(at.row);
  for (let index = at.index - 1; index >= 0; index -= 1) {
    if (indentOf(at.view.items[index]) < indent) {
      placeCursor(at.view, index);
      return true;
    }
  }
  return true;
}

function hasList(): boolean {
  return currentListId() !== null;
}

function hasCursor(): boolean {
  return cursorRow() !== null;
}

function motionCommand(id: string, label: string, kind: ListMotion): EvilCommandDefinition {
  return {
    id,
    label,
    when: hasList,
    need: ROW_ACTION_TEXT.noList,
    repeatable: kind !== "first" && kind !== "last",
    run: (count) => moveInList(kind, count),
  };
}

function rowAction(
  id: string,
  label: string,
  actions: Partial<Readonly<Record<EvilListId, readonly string[]>>>,
  aliases: readonly string[] = [],
): EvilCommandDefinition {
  return {
    id,
    label,
    aliases,
    when: hasCursor,
    need: ROW_ACTION_TEXT.noCursor,
    run: () => runRowMenuItem(actions),
  };
}

export const LIST_COMMANDS: readonly EvilCommandDefinition[] = [
  motionCommand("cursor-down", "Cursor down a row", "down"),
  motionCommand("cursor-up", "Cursor up a row", "up"),
  motionCommand("cursor-first", "Cursor to the first row", "first"),
  motionCommand("cursor-last", "Cursor to the last row", "last"),
  motionCommand("cursor-half-down", "Cursor half a page down", "half-down"),
  motionCommand("cursor-half-up", "Cursor half a page up", "half-up"),
  motionCommand("section-next", "Cursor to the next section", "section-next"),
  motionCommand("section-prev", "Cursor to the previous section", "section-prev"),
  {
    id: "cursor-open",
    label: "Open the row under the cursor",
    aliases: ["activate", "click row"],
    when: hasCursor,
    need: ROW_ACTION_TEXT.noCursor,
    run: openRow,
  },
  {
    id: "cursor-menu",
    label: "The row's context menu",
    aliases: ["right click", "row menu"],
    when: hasCursor,
    need: ROW_ACTION_TEXT.noCursor,
    run: rowMenu,
  },
  {
    id: "cursor-expand",
    label: "Expand the folder, or open the file",
    when: hasCursor,
    need: ROW_ACTION_TEXT.noCursor,
    run: expandRow,
  },
  {
    id: "cursor-collapse",
    label: "Collapse the folder, or go to its parent",
    when: hasCursor,
    need: ROW_ACTION_TEXT.noCursor,
    run: collapseRow,
  },
  rowAction("row-rename", "Rename the row", { sidebar: ["rename"], tree: ["rename"] }),
  rowAction(
    "row-copy-path",
    "Copy the row's path",
    { sidebar: ["copy-path"], tree: ["copy-path"], changes: ["copy-path"] },
    ["yank"],
  ),
  rowAction("row-copy-relative-path", "Copy the row's relative path", {
    tree: ["copy-relative-path"],
    changes: ["copy-relative-path"],
  }),
  rowAction("row-copy-branch", "Copy the workspace's branch name", {
    sidebar: ["copy-branch-name"],
  }),
  rowAction("row-mark-read", "Mark the workspace read or unread", {
    sidebar: ["mark-as-read", "mark-as-unread"],
  }),
  rowAction("row-pin", "Pin or unpin the workspace", { sidebar: ["pin"] }),
  rowAction("row-select", "Start selecting workspaces from this row", { sidebar: ["select"] }),
  rowAction("row-archive", "Archive the workspace", { sidebar: ["archive"] }),
  rowAction("row-open-to-side", "Open the file to the side", {
    tree: ["open-to-side"],
    changes: ["open-to-side"],
  }),
  rowAction("row-add-to-chat", "Add the file to the chat", {
    tree: ["add-to-chat"],
    changes: ["add-to-chat"],
  }),
  rowAction("row-open-file", "Open the changed file", { changes: ["open-file"] }),
  rowAction("row-open-in-editor", "Open the folder in the editor", {
    tree: ["open-in-editor"],
  }),
  rowAction("row-new-file", "New file here", { tree: ["new-file"] }),
  rowAction("row-new-folder", "New folder here", { tree: ["new-folder"] }),
  rowAction("row-duplicate", "Duplicate the file", {
    tree: ["duplicate"],
    changes: ["duplicate"],
  }),
  rowAction("row-delete", "Delete the file (asks first)", { tree: ["delete"] }),
  rowAction("row-revert", "Revert the file's changes (asks first)", {
    changes: ["revert"],
  }),
];
