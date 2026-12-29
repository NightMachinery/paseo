// YPaseo fork: see YPASEO.md. Mounts evil, the modal key layer: it tells the key handler what
// the app shows (route, workspace, dispatcher, command-center entries), renders the status line as
// a reserved row under the workspace chrome (app/_layout.tsx places it there), and the floating
// surfaces. With modal keys off it reads only the `:global` keymap (M-x, M-RET) and mounts just
// what those open (the palette, the help views, which-key for a longer global chord, and the
// keys.edn banner, since the user's file shapes `:global` too), plus the command-center entry
// that turns modal keys back on. On a compact (phone) layout it renders nothing.
import { useEffect, useMemo } from "react";
import { usePathname } from "expo-router";
import type { CommandCenterContribution } from "@/command-center/contributions";
import { useCommandCenterActions, useCommandCenterContributions } from "@/command-center/provider";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useHardwareKeyboardPresent } from "@/keyboard";
import { useKeyboardActionDispatcher } from "@/keyboard/keyboard-action-dispatcher-context";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { setCommandCenterFocusRestoreElement } from "@/utils/command-center-focus-restore";
import { attachRecentPlaces } from "./commands/recent-places.web";
import { attachEvilMenuKeys } from "./commands/window.web";
import { updateEvilAppState } from "./engine/app-state";
import {
  attachEvilController,
  attachEvilGlobalKeys,
  cancelPending,
  syncEvilState,
} from "./engine/controller.web";
import { isTextBox, selectedTextBox } from "./engine/focus.web";
import { EVIL_SETTINGS_TEXT, toggleEvilEnabled, useYpaseoEvilEnabled } from "./settings";
import { EvilHelpViews } from "./ui/help-views.web";
import { EvilKeymapBanner } from "./ui/keymap-banner.web";
import { EvilCursorRing } from "./ui/cursor-ring.web";
import { EvilHints } from "./ui/hints.web";
import { EvilPalette } from "./ui/palette.web";
import { EvilRecentList } from "./ui/recent-list.web";
import { EvilRegionLine } from "./ui/region-line.web";
import { EvilStatusLine } from "./ui/status-line.web";
import { useEvilStockLabelRefresh } from "./ui/stock-label-refresh.web";
import { ThemedEvilStyle } from "./ui/theme-variables.web";
import { EvilWhichKey } from "./ui/which-key.web";

function captureFocusRestore(): void {
  const active = document.activeElement;
  const box = isTextBox(active) ? active : selectedTextBox();
  setCommandCenterFocusRestoreElement(box);
}

function useToggleContribution(): void {
  const actions = useMemo<CommandCenterContribution[]>(
    () => [
      {
        id: "toggle-modal-keys",
        group: "actions",
        groupRank: 0,
        rank: 60,
        keywords: ["modal", "keys", "evil", "vim", "doom", "keyboard"],
        visibility: "query",
        run: () => {
          toggleEvilEnabled();
        },
        presentation: { kind: "action", title: EVIL_SETTINGS_TEXT.toggleLabel },
      },
    ],
    [],
  );
  useCommandCenterActions({ sourceId: "ypaseo-evil", enabled: true, actions });
}

function useAppStateBridge(): boolean {
  const pathname = usePathname();
  const workspace = useActiveWorkspaceSelection();
  const isCompact = useIsCompactFormFactor();
  const dispatcher = useKeyboardActionDispatcher();
  const { contributions } = useCommandCenterContributions();
  const serverId = workspace?.serverId ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  useEffect(() => {
    updateEvilAppState({ dispatcher, captureFocusRestore });
  }, [dispatcher]);
  useEffect(() => {
    updateEvilAppState({ contributions });
  }, [contributions]);
  useEffect(() => {
    updateEvilAppState({ isCompact });
  }, [isCompact]);
  useEffect(() => {
    const selection = serverId && workspaceId ? { serverId, workspaceId } : null;
    updateEvilAppState({ pathname, workspace: selection });
    cancelPending();
    syncEvilState();
  }, [pathname, serverId, workspaceId]);
  return isCompact;
}

function EvilSurfaces({ showStatusLine }: { showStatusLine: boolean }) {
  useEffect(() => attachEvilController(), []);
  useEffect(() => attachRecentPlaces(), []);
  useEffect(() => attachEvilMenuKeys(), []);
  return (
    <>
      <ThemedEvilStyle />
      <EvilKeymapBanner />
      {showStatusLine ? <EvilStatusLine /> : null}
      <EvilWhichKey />
      <EvilPalette />
      <EvilRecentList />
      <EvilHelpViews />
      <EvilRegionLine />
      <EvilCursorRing />
      <EvilHints />
    </>
  );
}

/** With modal keys off: the `:global` keys and the surfaces they open. */
function EvilGlobalSurfaces() {
  useEffect(() => attachEvilGlobalKeys(), []);
  return (
    <>
      <ThemedEvilStyle />
      <EvilKeymapBanner />
      <EvilWhichKey />
      <EvilPalette />
      <EvilHelpViews />
    </>
  );
}

export function YpaseoEvilHost() {
  const enabled = useYpaseoEvilEnabled();
  const isCompact = useAppStateBridge();
  const hasKeyboard = useHardwareKeyboardPresent();
  useToggleContribution();
  useEvilStockLabelRefresh(enabled && !isCompact);
  if (isCompact) {
    return null;
  }
  if (!enabled) {
    return <EvilGlobalSurfaces />;
  }
  return <EvilSurfaces showStatusLine={hasKeyboard} />;
}
