// YPaseo fork: see YPASEO.md. Evil's M-x palette, a key capture (capture.ts): its input keeps
// typing (and its editing keys), and the keys below move, walk the history, run and close it.
// It lists every evil command and, for M-x, the live command-center entries no evil command
// covers (models, modes, labels, plugin and git actions), ordered by commands/mx.ts. SPC h f
// opens the same palette to pick a command to describe. Closing puts focus back where it was,
// so M-x from the composer returns to the composer with its caret.
//
// The pickers are the same palette over places (commands/places.web.ts), ordered by
// commands/picker-order.ts, each with its own history: SPC SPC finds workspaces, tabs, agents and
// everything M-x lists; SPC RET lists workspaces; SPC , the shown workspace's tabs. The insert
// pickers list agents and desk nodes, and a pick inserts an agent id. A place picked keeps the mode
// the picker was opened from (engine/keep-normal.web.ts).
import type { CommandCenterContribution } from "@/command-center/contributions";
import type { KeyboardInputEvent } from "@/keyboard/internal/overlays";
import {
  loadMxHistory,
  orderMx,
  recordMx,
  saveMxHistory,
  stepMxInput,
  type MxHistory,
  type MxRange,
  type MxStorage,
} from "../commands/mx";
import {
  commandOrder,
  orderBySource,
  orderFinder,
  orderPicker,
  withVisits,
  PICKER_HISTORY_KEYS,
  type EvilPicker,
  type InsertPicker,
  type PickerItem,
  type PlaceEntry,
} from "../commands/picker-order";
import { commandNeed, type EvilCommand } from "../commands/registry";
import { STATIC_CONTRIBUTION_COMMANDS } from "../commands/stock";
import { primaryKey, type Keymap } from "../keymap/effective";
import { getEvilAppState } from "./app-state";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "./capture";
import { runEvilCommand, syncEvilState } from "./controller.web";
import { openDescribeCommand } from "./help.web";
import { keptMode, noteInsertAsked } from "./keep-normal.web";
import { getEvilRuntime } from "./runtime.web";
import { useEvilUiStore, type EvilPalettePurpose, type EvilPaletteState } from "./store";
import { restoreSurfaceReturn, takeSurfaceReturn, type SurfaceReturn } from "./surface-focus.web";

export const PALETTE_SURFACE_ATTRIBUTE = "data-ypaseo-evil-surface";
const PALETTE_SURFACE = "palette";
const PAGE_ROWS = 8;

/** The command-center entry evil's settings toggle publishes; M-x lists modal-keys-toggle. */
const EVIL_OWN_CONTRIBUTION = "ypaseo-evil:toggle-modal-keys";

/**
 * The workspace's own command-center entries (command-center/workspace-contributions.ts, source
 * "workspace") that run what an evil command runs. Its other entries (the other git actions,
 * labels, open-in-split variants, copy file path) have no evil command and are listed as stock.
 */
export const WORKSPACE_CONTRIBUTION_COMMANDS: Readonly<Record<string, string>> = {
  "workspace:tab:open:changes": "changes-open",
  "workspace:tab:open:files": "explorer-files",
  "workspace:tab:open:pull-request": "pull-request-open",
  "workspace:tab:previous": "tab-prev",
  "workspace:tab:next": "tab-next",
  "workspace:tab:close-current": "tab-close",
  "workspace:tab:rename-current": "tab-rename",
  "workspace:tab:copy-id": "yank-id",
  "workspace:tab:message-delivery": "message-delivery",
  "workspace:tab:chat-display": "chat-display",
  "workspace:tab:follow-reply": "follow-reply",
  "workspace:tab:compaction": "compaction",
  "workspace:tab:reload-current": "tab-reload",
  "workspace:tab:copy-resume-command": "yank-resume",
  "workspace:tab:reveal-in-files": "tab-reveal-in-files",
  "workspace:tab:close-left": "tab-close-left",
  "workspace:tab:close-right": "tab-close-right",
  "workspace:tab:close-others": "tab-close-others",
  "workspace:tab:new-agent": "agent-new",
  "workspace:tab:new-terminal": "terminal-new",
  "workspace:tab:new-browser": "browser-new",
  "workspace:pane:split-right": "pane-split-right",
  "workspace:pane:split-down": "pane-split-down",
  "workspace:pane:focus-left": "pane-left",
  "workspace:pane:focus-right": "pane-right",
  "workspace:pane:focus-up": "pane-up",
  "workspace:pane:focus-down": "pane-down",
  "workspace:pane:move-tab-left": "tab-move-left",
  "workspace:pane:move-tab-right": "tab-move-right",
  "workspace:pane:move-tab-up": "tab-move-up",
  "workspace:pane:move-tab-down": "tab-move-down",
  "workspace:pane:close": "pane-close",
  "workspace:pane:focus-mode-toggle": "focus-mode-toggle",
  "workspace:git:archive-workspace": "workspace-archive",
};

/** Command-center entries an evil command already runs, listed once as that command. */
const COVERED_CONTRIBUTIONS: ReadonlySet<string> = new Set([
  EVIL_OWN_CONTRIBUTION,
  ...Object.keys(WORKSPACE_CONTRIBUTION_COMMANDS),
  ...Object.entries(STATIC_CONTRIBUTION_COMMANDS)
    .filter(([, mapping]) => mapping.command !== null)
    .map(([id]) => id),
]);

export interface CommandEntry extends PickerItem {
  kind: "command";
  command: EvilCommand;
}

export interface StockEntry extends PickerItem {
  kind: "stock";
  contribution: CommandCenterContribution;
  /** A subtitle, section or "current" for a selected choice. */
  detail: string | null;
}

export type PaletteEntry = CommandEntry | StockEntry | PlaceEntry;

/** The pickers among the palette's purposes. */
export function pickerOf(purpose: EvilPalettePurpose): EvilPicker | null {
  return purpose === "run" || purpose === "describe" ? null : purpose;
}

/** Whether a pick inserts an agent id; S-RET then keeps the picker open for another. */
export function isInsertPicker(purpose: EvilPalettePurpose): purpose is InsertPicker {
  return purpose === "agent-id" || purpose === "desk-agent-id";
}

export interface PaletteRow {
  entry: PaletteEntry;
  highlights: readonly MxRange[];
  /** The primary key, or null (stock entries and unbound commands have none). */
  keys: string | null;
  /** What the command needs when it cannot run here, shown in place of its keys. */
  need: string | null;
}

type PaletteKey =
  | "next"
  | "previous"
  | "first"
  | "last"
  | "page-down"
  | "page-up"
  | "history-back"
  | "history-forward"
  | "run"
  | "run-stay"
  | "close";

const PALETTE_KEYS: Readonly<Record<string, PaletteKey>> = {
  "C-n": "next",
  "C-j": "next",
  "<down>": "next",
  TAB: "next",
  "C-p": "previous",
  "C-k": "previous",
  "<up>": "previous",
  "S-TAB": "previous",
  "M-<": "first",
  "M->": "last",
  "<next>": "page-down",
  "<prior>": "page-up",
  "M-p": "history-back",
  "M-n": "history-forward",
  RET: "run",
  "S-RET": "run-stay",
  ESC: "close",
  "C-g": "close",
  "C-[": "close",
};

function storage(): MxStorage | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

function contributionLabel(contribution: CommandCenterContribution): string {
  const presentation = contribution.presentation;
  return presentation.kind === "action" ? presentation.title : presentation.path.join(" › ");
}

function contributionDetail(contribution: CommandCenterContribution): string | null {
  const presentation = contribution.presentation;
  if (presentation.kind === "choice") {
    return presentation.selected ? "current" : null;
  }
  return presentation.subtitle ?? presentation.sectionTitle ?? null;
}

/** The live command-center entries no evil command covers. */
function liveStockContributions(): CommandCenterContribution[] {
  return getEvilAppState().contributions.filter((c) => !COVERED_CONTRIBUTIONS.has(c.id));
}

function commandEntry(command: EvilCommand): CommandEntry {
  return {
    kind: "command",
    key: command.id,
    id: command.id,
    label: command.label,
    aliases: command.aliases,
    order: 0,
    current: false,
    command,
  };
}

function stockEntry(contribution: CommandCenterContribution): StockEntry {
  return {
    kind: "stock",
    key: `stock:${contribution.id}`,
    id: contribution.id,
    label: contributionLabel(contribution),
    aliases: contribution.keywords,
    order: 0,
    current: false,
    contribution,
    detail: contributionDetail(contribution),
  };
}

/** M-x's entries numbered after the finder's places, in M-x's empty-query order. */
function finderCommands(entries: readonly PaletteEntry[], from: number, history: MxHistory) {
  const order = commandOrder(entries, history, from);
  return entries.map((entry) => ({ ...entry, order: order.get(entry.key) ?? from }));
}

/** Everything the palette lists before narrowing. M-x: commands it offers plus stock entries;
 * describe: every registered command; a picker: its places (and, for find, what M-x lists). */
export function paletteEntries(state: EvilPaletteState): PaletteEntry[] {
  const picker = pickerOf(state.purpose);
  if (picker && picker !== "find") {
    return [...state.places];
  }
  const commands = getEvilRuntime()
    .registry.list()
    .filter((command) => {
      if (
        command.id === "update-agent-models" &&
        !getEvilAppState().contributions.some((c) => c.id === "model-upgrade:update-agent-models")
      )
        return false;
      return state.purpose === "describe" || command.palette;
    });
  const listed = [...commands.map(commandEntry), ...state.stock.map(stockEntry)];
  if (state.purpose === "find") {
    return [...state.places, ...finderCommands(listed, state.places.length, state.history)];
  }
  return listed;
}

function toRow(input: {
  entry: PaletteEntry;
  highlights: readonly MxRange[];
  purpose: EvilPalettePurpose;
  keymap: Keymap;
}): PaletteRow {
  const { entry, highlights, purpose, keymap } = input;
  if (entry.kind !== "command") {
    return { entry, highlights, keys: null, need: null };
  }
  const keys = primaryKey(keymap, entry.command.id) || null;
  const need = purpose === "run" || purpose === "find" ? commandNeed(entry.command) : null;
  return { entry, highlights, keys, need };
}

/** A picker's entries in its order; null for M-x and describe, which order as amx does. */
function pickerMatches(state: EvilPaletteState, entries: readonly PaletteEntry[]) {
  if (state.purpose === "find") {
    return orderFinder(entries, state.query, state.history, state.visited);
  }
  if (state.purpose === "workspace" || state.purpose === "tab") {
    return orderPicker(entries, state.query, withVisits(state.history, state.visited));
  }
  if (isInsertPicker(state.purpose)) {
    return orderBySource(entries, state.query);
  }
  return null;
}

/**
 * The rows for the palette's query: the ones that can run here first, each part in amx order. Keys
 * come from the keymap given, so a view passes the one in force (ui/keymap-in-force.web.ts).
 */
export function paletteRows(state: EvilPaletteState, keymap: Keymap): PaletteRow[] {
  const entries = paletteEntries(state);
  const matches = pickerMatches(state, entries) ?? orderMx(entries, state.query, state.history);
  const rows = matches.map((match) =>
    toRow({ entry: match.item, highlights: match.highlights, purpose: state.purpose, keymap }),
  );
  return [...rows.filter((r) => r.need === null), ...rows.filter((r) => r.need !== null)];
}

let returnPoint: SurfaceReturn | null = null;
let activeCapture: EvilCapture | null = null;
let openings = 0;

function surfaceElement(): Element | null {
  return document.querySelector(`[${PALETTE_SURFACE_ATTRIBUTE}="${PALETTE_SURFACE}"]`);
}

function setPalette(patch: Partial<EvilPaletteState>): void {
  const state = useEvilUiStore.getState().palette;
  if (state) {
    useEvilUiStore.setState({ palette: { ...state, ...patch } });
  }
}

/** The input changed: the first match is active again and M-p starts from the newest input. */
export function setPaletteQuery(query: string): void {
  setPalette({ query, index: 0, historyAt: -1 });
}

/** A row was pointed at. */
export function setPaletteIndex(index: number): void {
  setPalette({ index });
}

function clampIndex(index: number, total: number): number {
  return total === 0 ? 0 : Math.max(0, Math.min(total - 1, index));
}

function wrapIndex(index: number, total: number): number {
  return total === 0 ? 0 : (index + total) % total;
}

function walkHistory(state: EvilPaletteState, by: 1 | -1): void {
  const draft = state.historyAt < 0 ? state.query : state.draft;
  const step = stepMxInput({ inputs: state.history.inputs, at: state.historyAt, by, draft });
  setPalette({ query: step.text, historyAt: step.at, draft, index: 0 });
}

function moveBy(state: EvilPaletteState, key: PaletteKey, total: number): void {
  const at = clampIndex(state.index, total);
  const targets: Partial<Record<PaletteKey, number>> = {
    next: wrapIndex(at + 1, total),
    previous: wrapIndex(at - 1, total),
    first: 0,
    last: total - 1,
    "page-down": at + PAGE_ROWS,
    "page-up": at - PAGE_ROWS,
  };
  setPalette({ index: clampIndex(targets[key] ?? at, total) });
}

function onPaletteKey(key: PaletteKey): void {
  const state = useEvilUiStore.getState().palette;
  if (!state) {
    return;
  }
  if (key === "close") {
    closePalette("dismissed");
    return;
  }
  if (key === "history-back" || key === "history-forward") {
    walkHistory(state, key === "history-back" ? 1 : -1);
    return;
  }
  const rows = paletteRows(state, getEvilRuntime().keymap);
  if (key === "run" || key === "run-stay") {
    const row = rows[clampIndex(state.index, rows.length)];
    if (row && key === "run") {
      pickPaletteRow(row);
    } else if (row && isInsertPicker(state.purpose)) {
      insertAndStay(state, row);
    }
    return;
  }
  moveBy(state, key, rows.length);
}

/** S-RET in an insert picker: inserts the row's id and starts over for the next one. */
function insertAndStay(state: EvilPaletteState, row: PaletteRow): void {
  if (row.entry.kind !== "place") {
    return;
  }
  const history = recordMx(state.history, row.entry.key, state.query);
  saveMxHistory(history, storage(), historyKey(state.purpose));
  row.entry.run?.();
  setPalette({ query: "", index: 0, historyAt: -1, draft: "", history });
}

function paletteCapture(badge: string): EvilCapture {
  return {
    badge,
    survivesBlur: true,
    onKey(stroke: string, event: KeyboardInputEvent): boolean {
      const key = PALETTE_KEYS[stroke];
      if (key) {
        onPaletteKey(key);
        return true;
      }
      // Option changes the character on a Mac (Option-p types π); keep it out of the input.
      return event.altKey;
    },
    onCancel() {
      closePalette("cancelled");
    },
    contains(target) {
      const surface = surfaceElement();
      return target instanceof Node && surface !== null && surface.contains(target);
    },
  };
}

const PALETTE_BADGES: Readonly<Record<EvilPalettePurpose, string>> = {
  run: "M-x",
  describe: "PICK",
  find: "FIND",
  workspace: "PICK",
  tab: "PICK",
  "agent-id": "PICK",
  "desk-agent-id": "PICK",
  starter: "PICK",
};

/** Where a palette's history is kept: M-x's, or the picker's own. */
function historyKey(purpose: EvilPalettePurpose): string | undefined {
  const picker = pickerOf(purpose);
  return picker ? PICKER_HISTORY_KEYS[picker] : undefined;
}

/**
 * The keys that rank a picker's places. The finder ranks its workspaces as the workspace picker
 * does, so it gets that picker's picks behind the visits; the others add their own history when
 * they order (paletteRows).
 */
function rankingKeys(purpose: EvilPalettePurpose, visited: readonly string[]): readonly string[] {
  if (purpose !== "find") {
    return visited;
  }
  return withVisits(loadMxHistory(storage(), PICKER_HISTORY_KEYS.workspace), visited).recent;
}

/**
 * Opens M-x (run), the command picker of SPC h f (describe), or a picker over `places` (find,
 * workspace, tab, the insert pickers). count: typed before M-x. loading: the places follow with
 * fillPalette. Returns the opening's serial, which fillPalette takes.
 */
export function openPalette(input: {
  purpose: EvilPalettePurpose;
  count: number | null;
  places?: readonly PlaceEntry[];
  visited?: readonly string[];
  loading?: boolean;
}): number {
  // Read before the palette's input takes focus: the mode a place picked here keeps.
  const opened = keptMode();
  returnPoint = takeSurfaceReturn();
  const serial = ++openings;
  const listsCommands = input.purpose === "run" || input.purpose === "find";
  useEvilUiStore.setState({
    palette: {
      purpose: input.purpose,
      query: "",
      index: 0,
      count: input.count,
      historyAt: -1,
      draft: "",
      history: loadMxHistory(storage(), historyKey(input.purpose)),
      stock: listsCommands ? liveStockContributions() : [],
      places: input.places ?? [],
      visited: rankingKeys(input.purpose, input.visited ?? []),
      opened,
      loading: input.loading ?? false,
      serial,
    },
  });
  activeCapture = paletteCapture(PALETTE_BADGES[input.purpose]);
  beginEvilCapture(activeCapture);
  return serial;
}

/** Hands a palette opened with `loading` its places; false when that one is no longer open. */
export function fillPalette(serial: number, places: readonly PlaceEntry[]): boolean {
  if (useEvilUiStore.getState().palette?.serial !== serial) {
    return false;
  }
  setPalette({ places, loading: false });
  return true;
}

export function isPaletteOpen(): boolean {
  return useEvilUiStore.getState().palette !== null;
}

/**
 * Closes the palette. picked: a command runs next, so a text box it was opened from stays
 * selected for `i`; dismissed (ESC, C-g, a click outside): focus goes back; cancelled (focus,
 * route or an overlay moved on): focus stays where it went.
 */
export function closePalette(how: "picked" | "dismissed" | "cancelled"): void {
  if (activeCapture) {
    endEvilCapture(activeCapture);
    activeCapture = null;
  }
  if (!isPaletteOpen()) {
    return;
  }
  const surface = surfaceElement();
  const opened = useEvilUiStore.getState().palette?.opened;
  const point = returnPoint
    ? backToTyping(returnPoint, opened === "insert" && how === "dismissed")
    : null;
  returnPoint = null;
  useEvilUiStore.setState({ palette: null });
  if (point && how !== "cancelled") {
    restoreSurfaceReturn({ point, picked: how === "picked", surface });
  }
  queueMicrotask(syncEvilState);
}

/**
 * A palette opened from Insert gives Insert back when dismissed. Opened by a command M-x ran from a
 * text box, it finds that box only selected (the pick left it so); focus goes back into it then.
 */
function backToTyping(point: SurfaceReturn, typing: boolean): SurfaceReturn {
  if (!typing || point.focused || !point.selected?.isConnected) {
    return point;
  }
  noteInsertAsked();
  return { focused: point.selected, selected: null };
}

/** Runs (or, for SPC h f, describes) a row, or goes to the place it names, recording the pick
 * in the palette's history. A place keeps the mode the picker was opened from: from Insert, focus
 * goes back to the text box and follows into the new place's composer. */
export function pickPaletteRow(row: PaletteRow): void {
  const state = useEvilUiStore.getState().palette;
  if (!state) {
    return;
  }
  if (state.purpose === "describe") {
    const point = returnPoint;
    returnPoint = null;
    closePalette("cancelled");
    if (row.entry.kind === "command") {
      openDescribeCommand({ command: row.entry.command.id, returnTo: point });
    }
    return;
  }
  saveMxHistory(
    recordMx(state.history, row.entry.key, state.query),
    storage(),
    historyKey(state.purpose),
  );
  const entry = row.entry;
  if (entry.kind === "place") {
    closePalette(state.opened === "insert" ? "dismissed" : "picked");
    entry.run?.();
    return;
  }
  closePalette("picked");
  if (entry.kind === "command") {
    runEvilCommand(entry.command.id, state.count);
  } else {
    void entry.contribution.run?.();
  }
}
