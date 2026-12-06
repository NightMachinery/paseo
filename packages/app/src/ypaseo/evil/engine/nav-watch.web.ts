// YPaseo fork: see YPASEO.md. Keeps evil's navigation state in step with the app:
// - a list region gaining focus by a key (M-1, SPC w 3) puts the cursor on its active row and
//   scrolls to it; gaining it by a pointer press puts the cursor on the pressed row (else the
//   active row) and never scrolls, so the click lands; leaving it drops the cursor;
// - a permission or question arriving for the focused agent, or the cursor moving onto or off a
//   row, refreshes the localleader contexts (and the status line's context pill);
// - the keep-Normal guard (keep-normal.web.ts) listens while evil is on.

import { useSessionStore } from "@/stores/session-store";
import { clearListCursor, startCursor } from "../commands/list-adapters.web";
import { getEvilAppState } from "./app-state";
import { pointerPressTarget, syncEvilState } from "./controller.web";
import { listIdFor } from "./focus.web";
import { attachKeepNormal } from "./keep-normal.web";
import { useEvilNavStore } from "./nav-store";
import { useEvilUiStore } from "./store";

function listOfUi(): ReturnType<typeof listIdFor> {
  const { region, tabKind } = useEvilUiStore.getState();
  return listIdFor(region, tabKind);
}

/** Starts the watchers; returns the stop function. */
export function attachEvilNav(): () => void {
  let list = listOfUi();
  let frame = 0;
  const unsubscribeUi = useEvilUiStore.subscribe((state, previous) => {
    if (state.region === previous.region && state.tabKind === previous.tabKind) {
      return;
    }
    const next = listOfUi();
    if (next === list) {
      return;
    }
    list = next;
    clearListCursor();
    if (frame) cancelAnimationFrame(frame);
    // Read now: by the next frame the press may be over, but it still caused this change.
    const pressed = pointerPressTarget() ?? undefined;
    // The list renders a frame after its tab is chosen.
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (list && list === listOfUi()) {
        startCursor(list, pressed);
      }
    });
  });
  const unsubscribeCursor = useEvilNavStore.subscribe((state, previous) => {
    if (state.cursor?.list !== previous.cursor?.list || !state.cursor !== !previous.cursor) {
      syncEvilState();
    }
  });
  const unsubscribeSessions = useSessionStore.subscribe((state, previous) => {
    const serverId = getEvilAppState().workspace?.serverId;
    if (!serverId) {
      return;
    }
    const now = state.sessions[serverId]?.pendingPermissions;
    if (now !== previous.sessions[serverId]?.pendingPermissions) {
      syncEvilState();
    }
  });
  const detachKeepNormal = attachKeepNormal();
  return () => {
    if (frame) cancelAnimationFrame(frame);
    unsubscribeUi();
    unsubscribeCursor();
    unsubscribeSessions();
    detachKeepNormal();
    clearListCursor();
  };
}
