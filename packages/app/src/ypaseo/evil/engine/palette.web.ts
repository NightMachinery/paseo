// YPaseo fork: see YPASEO.md. Evil's M-x palette, a key capture (capture.ts): its input keeps
// typing (and its editing keys), and the keys below move, walk the history, run and close it.
// It lists every evil command and, for M-x, the live command-center entries no evil command
// covers (models, modes, labels, plugin and git actions), ordered by commands/mx.ts. SPC h f
// opens the same palette to pick a command to describe. Closing puts focus back where it was,
// so M-x from the composer returns to the composer with its caret.
import type { CommandCenterContribution } from "@/command-center/contributions";
import type { KeyboardInputEvent } from "@/keyboard/internal/overlays";
import {
  loadMxHistory,
  orderMx,
  recordMx,
  saveMxHistory,
  stepMxInput,
  type MxItem,
  type MxRange,
  type MxStorage,
} from "../commands/mx";
import { commandNeed, type EvilCommand } from "../commands/registry";
import { STATIC_CONTRIBUTION_COMMANDS } from "../commands/stock";
import { primaryKey } from "../keymap/effective";
import { getEvilAppState } from "./app-state";
import { beginEvilCapture, endEvilCapture, type EvilCapture } from "./capture";
import { runEvilCommand, syncEvilState } from "./controller.web";
import { openDescribeCommand } from "./help.web";
import { getEvilRuntime } from "./runtime.web";
import { useEvilUiStore, type EvilPalettePurpose, type EvilPaletteState } from "./store";
import { restoreSurfaceReturn, takeSurfaceReturn, type SurfaceReturn } from "./surface-focus.web";

export const PALETTE_SURFACE_ATTRIBUTE = "data-ypaseo-evil-surface";
const PALETTE_SURFACE = "palette";
const PAGE_ROWS = 8;

/** The command-center entry evil's settings toggle publishes; M-x lists modal-keys-toggle. */
const EVIL_OWN_CONTRIBUTION = "ypaseo-evil:toggle-modal-keys";

/** Command-center entries an evil command already runs, listed once as that command. */
const COVERED_CONTRIBUTIONS: ReadonlySet<string> = new Set([
  EVIL_OWN_CONTRIBUTION,
  ...Object.entries(STATIC_CONTRIBUTION_COMMANDS)
    .filter(([, mapping]) => mapping.command !== null)
    .map(([id]) => id),
]);

export interface CommandEntry extends MxItem {
  kind: "command";
  command: EvilCommand;
}

export interface StockEntry extends MxItem {
  kind: "stock";
  contribution: CommandCenterContribution;
  /** A subtitle, section or "current" for a selected choice. */
  detail: string | null;
}

export type PaletteEntry = CommandEntry | StockEntry;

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
    contribution,
    detail: contributionDetail(contribution),
  };
}

/** Everything the palette lists before narrowing. M-x: commands it offers plus stock entries;
 * describe: every registered command. */
export function paletteEntries(state: EvilPaletteState): PaletteEntry[] {
  const commands = getEvilRuntime()
    .registry.list()
    .filter((command) => state.purpose === "describe" || command.palette);
  return [...commands.map(commandEntry), ...state.stock.map(stockEntry)];
}

function toRow(input: {
  entry: PaletteEntry;
  highlights: readonly MxRange[];
  purpose: EvilPalettePurpose;
}): PaletteRow {
  const { entry, highlights, purpose } = input;
  if (entry.kind === "stock") {
    return { entry, highlights, keys: null, need: null };
  }
  const keys = primaryKey(getEvilRuntime().keymap, entry.command.id) || null;
  const need = purpose === "run" ? commandNeed(entry.command) : null;
  return { entry, highlights, keys, need };
}

/** The rows for the palette's query: the ones that can run here first, each part in amx order. */
export function paletteRows(state: EvilPaletteState): PaletteRow[] {
  const matches = orderMx(paletteEntries(state), state.query, state.history);
  const rows = matches.map((match) =>
    toRow({ entry: match.item, highlights: match.highlights, purpose: state.purpose }),
  );
  return [...rows.filter((r) => r.need === null), ...rows.filter((r) => r.need !== null)];
}

let returnPoint: SurfaceReturn | null = null;
let activeCapture: EvilCapture | null = null;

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
  const rows = paletteRows(state);
  if (key === "run") {
    const row = rows[clampIndex(state.index, rows.length)];
    if (row) {
      pickPaletteRow(row);
    }
    return;
  }
  moveBy(state, key, rows.length);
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

/** Opens M-x (run) or the command picker of SPC h f (describe). count: typed before M-x. */
export function openPalette(input: { purpose: EvilPalettePurpose; count: number | null }): void {
  returnPoint = takeSurfaceReturn();
  const stock = input.purpose === "run" ? liveStockContributions() : [];
  useEvilUiStore.setState({
    palette: {
      purpose: input.purpose,
      query: "",
      index: 0,
      count: input.count,
      historyAt: -1,
      draft: "",
      history: loadMxHistory(storage()),
      stock,
    },
  });
  activeCapture = paletteCapture(input.purpose === "run" ? "M-x" : "PICK");
  beginEvilCapture(activeCapture);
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
  const point = returnPoint;
  returnPoint = null;
  useEvilUiStore.setState({ palette: null });
  if (point && how !== "cancelled") {
    restoreSurfaceReturn({ point, picked: how === "picked", surface });
  }
  queueMicrotask(syncEvilState);
}

/** Runs (or, for SPC h f, describes) a row, recording a run in M-x's history. */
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
  saveMxHistory(recordMx(state.history, row.entry.key, state.query), storage());
  closePalette("picked");
  if (row.entry.kind === "command") {
    runEvilCommand(row.entry.command.id, state.count ?? 1);
  } else {
    void row.entry.contribution.run();
  }
}
