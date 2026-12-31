// YPaseo fork: see YPASEO.md. Evil's list cursor: a ring drawn over the row under the cursor in
// the sidebar, the file tree or the changed files. The ring is a portal into the row itself, so
// it moves with the row whatever moves it, is clipped by the list, and stays under menus and
// dialogs; upstream's rows stay untouched and their own hover and selection styles show beside
// it. Mounting it also starts the navigation watchers (engine/nav-watch.web.ts).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cursorRow } from "../commands/list-adapters.web";
import { useEvilNavStore } from "../engine/nav-store";
import { attachEvilNav } from "../engine/nav-watch.web";
import { useEvilUiStore } from "../engine/store";

const ROW_CHANGES: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["data-testid"],
};

export function EvilCursorRing() {
  const [row, setRow] = useState<HTMLElement | null>(null);

  useEffect(() => attachEvilNav(), []);

  useEffect(() => {
    let frame = 0;
    let observed: HTMLElement | null = null;
    const mutations = new MutationObserver(() => schedule());
    function observe(scroller: HTMLElement | null) {
      if (scroller === observed) return;
      mutations.disconnect();
      if (scroller) mutations.observe(scroller, ROW_CHANGES);
      observed = scroller;
    }
    function update() {
      frame = 0;
      const at = useEvilUiStore.getState().mode === "raw" ? null : cursorRow();
      if (at) {
        observe(at.view.adapter.scroller());
      } else if (!useEvilNavStore.getState().cursor) {
        // With a cursor whose row is not rendered right now, keep watching for its return.
        observe(null);
      }
      setRow(at?.row ?? null);
    }
    function schedule() {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    }
    const unsubscribeNav = useEvilNavStore.subscribe(schedule);
    const unsubscribeUi = useEvilUiStore.subscribe(schedule);
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      mutations.disconnect();
      unsubscribeNav();
      unsubscribeUi();
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  if (!row) {
    return null;
  }
  return createPortal(
    <div className="ev-cursor-ring" data-testid="ypaseo-evil-cursor-ring" aria-hidden />,
    row,
  );
}
