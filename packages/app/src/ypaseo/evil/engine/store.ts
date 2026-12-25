// YPaseo fork: see YPASEO.md. What evil's surfaces show: the mode, where Normal-mode keys act, the
// pending sequence and count, the feedback line and the open surface. The controller writes it;
// the status line, which-key and M-x read it. The sequence machine's own state (the frozen map)
// stays in the controller.

import { create } from "zustand";
import type { CommandCenterContribution } from "@/command-center/contributions";
import type { HelpPlace } from "../commands/help";
import type { MxHistory } from "../commands/mx";
import type { EvilPicker, PlaceEntry } from "../commands/picker-order";
import type { CaptureKind, EvilMode } from "./machine";
import type { ContextMapName } from "../keymap/keyfile";

/** Where Normal-mode keys act: the left sidebar, the focused split pane, or the right explorer. */
export type EvilRegion = "sidebar" | "main" | "explorer";

/** What owns the keys in raw mode, for the badge. */
export type RawSurface = "terminal" | "editor" | "web";

export interface EvilFeedback {
  text: string;
  id: number;
  /** A key sequence being read (describe key), for the view to show as keycaps between two
   * pieces of words; text holds the same line as plain words. */
  keys?: EvilFeedbackKeys;
}

export interface EvilFeedbackKeys {
  before: string;
  strokes: readonly string[];
  after: string;
}

/** What a pick in the palette does: run the command (M-x), describe it (SPC h f), or go to the
 * place it names: SPC SPC finds places and commands, SPC RET workspaces, SPC , the workspace's
 * tabs (commands/picker-order.ts). The insert pickers put an agent's id into the composer. */
export type EvilPalettePurpose = "run" | "describe" | EvilPicker;

export interface EvilPaletteState {
  purpose: EvilPalettePurpose;
  query: string;
  index: number;
  /** A count typed before M-x, passed to a repeatable command; null when none was typed. */
  count: number | null;
  /** Where M-p and M-n are in the input history: -1 is the draft. */
  historyAt: number;
  draft: string;
  /** The history (M-x's, or the picker's own) as it was when the palette opened. */
  history: MxHistory;
  /** The command center's entries no evil command covers (M-x and find), as they were at opening. */
  stock: readonly CommandCenterContribution[];
  /** The places a picker lists, as they were when it opened. */
  places: readonly PlaceEntry[];
  /** The places are still being read (the desk's); fillPalette hands them over. */
  loading: boolean;
  /**
   * The keys of the places visited, most recent first, which lead the picker's order. In the
   * finder: the workspace picker's visits and picks, which rank its workspaces as SPC RET does.
   */
  visited: readonly string[];
  /** The mode it was opened from, which a place picked in it keeps (engine/keep-normal.web.ts). */
  opened: "normal" | "insert";
  /** Counts the openings, so a palette opened by a pick in another one is a new view. */
  serial: number;
}

/** The open help view (ui/help-*.web.tsx), one at a time. place: the maps consulted where the
 * keys were when it opened; normal: whether that was Normal mode (which reaches the localleader). */
export type EvilHelpState =
  | { kind: "cheatsheet" }
  | { kind: "bindings"; filter: string; place: HelpPlace }
  | {
      kind: "describe-key";
      strokes: readonly string[];
      done: boolean;
      place: HelpPlace;
      normal: boolean;
    }
  | { kind: "describe-command"; command: string; place: HelpPlace };

export interface EvilUiState {
  mode: EvilMode;
  rawSurface: RawSurface | null;
  region: EvilRegion;
  /** The focused tab's kind in the region ("agent", "terminal", ...), or null. */
  tabKind: string | null;
  contexts: readonly ContextMapName[];
  count: string;
  pending: readonly string[];
  capture: CaptureKind | null;
  whichKeyOpen: boolean;
  feedback: EvilFeedback | null;
  palette: EvilPaletteState | null;
  help: EvilHelpState | null;
  /** The active key capture's badge ("M-x"), or null (capture.ts). */
  captureBadge: string | null;
  /** Whether a text box Escape left is still outlined for `i`. */
  hasSelectedBox: boolean;
  /** The list cursor's row and the rendered row count, for the right cluster ("3/17"). */
  listPosition: { index: number; total: number } | null;
}

export const INITIAL_EVIL_UI: EvilUiState = {
  mode: "normal",
  rawSurface: null,
  region: "main",
  tabKind: null,
  contexts: [],
  count: "",
  pending: [],
  capture: null,
  whichKeyOpen: false,
  feedback: null,
  palette: null,
  help: null,
  captureBadge: null,
  hasSelectedBox: false,
  listPosition: null,
};

export const useEvilUiStore = create<EvilUiState>()(() => INITIAL_EVIL_UI);

let feedbackId = 0;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

/** Shows a line in the status line's feedback slot for a few seconds. */
export function showEvilFeedback(text: string, durationMs = 3000, keys?: EvilFeedbackKeys): void {
  feedbackId += 1;
  const id = feedbackId;
  useEvilUiStore.setState({ feedback: keys ? { text, id, keys } : { text, id } });
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
  }
  feedbackTimer = setTimeout(() => {
    if (useEvilUiStore.getState().feedback?.id === id) {
      useEvilUiStore.setState({ feedback: null });
    }
  }, durationMs);
}
