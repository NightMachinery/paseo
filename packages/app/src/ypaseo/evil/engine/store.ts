// YPaseo fork: see YPASEO.md. What evil's surfaces show: the mode, where Normal-mode keys act, the
// pending sequence and count, the feedback line and the open surface. The controller writes it;
// the status line, which-key and M-x read it. The sequence machine's own state (the frozen map)
// stays in the controller.

import { create } from "zustand";
import type { CaptureKind, EvilMode } from "./machine";
import type { ContextMapName } from "../keymap/keyfile";

/** Where Normal-mode keys act: the left sidebar, the focused split pane, or the right explorer. */
export type EvilRegion = "sidebar" | "main" | "explorer";

/** What owns the keys in raw mode, for the badge. */
export type RawSurface = "terminal" | "editor" | "web";

export interface EvilFeedback {
  text: string;
  id: number;
}

export interface EvilPaletteState {
  query: string;
  index: number;
}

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
  /** The active key capture's badge ("M-x"), or null (capture.ts). */
  captureBadge: string | null;
  /** Whether a text box Escape left is still outlined for `i`. */
  hasSelectedBox: boolean;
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
  captureBadge: null,
  hasSelectedBox: false,
};

export const useEvilUiStore = create<EvilUiState>()(() => INITIAL_EVIL_UI);

let feedbackId = 0;
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;

/** Shows a line in the status line's feedback slot for a few seconds. */
export function showEvilFeedback(text: string, durationMs = 3000): void {
  feedbackId += 1;
  const id = feedbackId;
  useEvilUiStore.setState({ feedback: { text, id } });
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
  }
  feedbackTimer = setTimeout(() => {
    if (useEvilUiStore.getState().feedback?.id === id) {
      useEvilUiStore.setState({ feedback: null });
    }
  }, durationMs);
}
