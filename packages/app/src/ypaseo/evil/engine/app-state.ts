// YPaseo fork: see YPASEO.md. What the app tells evil, kept outside React so key handling and
// commands read it at the moment a key arrives. The host component (host.web.tsx) writes it.
import type { CommandCenterContribution } from "@/command-center/contributions";
import type { createKeyboardActionDispatcher } from "@/keyboard/keyboard-action-dispatcher";
import type { ActiveWorkspaceSelection } from "@/stores/last-workspace-selection";

export type EvilDispatcher = ReturnType<typeof createKeyboardActionDispatcher>;

export interface EvilAppState {
  pathname: string;
  workspace: ActiveWorkspaceSelection | null;
  isCompact: boolean;
  dispatcher: EvilDispatcher | null;
  contributions: readonly CommandCenterContribution[];
  /** Remembers what to focus again when a stock palette that evil opened closes. */
  captureFocusRestore: () => void;
}

function noop(): void {}

let appState: EvilAppState = {
  pathname: "/",
  workspace: null,
  isCompact: false,
  dispatcher: null,
  contributions: [],
  captureFocusRestore: noop,
};

export function getEvilAppState(): EvilAppState {
  return appState;
}

export function updateEvilAppState(patch: Partial<EvilAppState>): void {
  appState = { ...appState, ...patch };
}

/** Whether a workspace is on screen (its tabs, panes and composer can take commands). */
export function isWorkspaceShown(): boolean {
  return appState.workspace !== null && !appState.pathname.startsWith("/settings");
}
