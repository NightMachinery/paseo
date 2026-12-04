// YPaseo fork: see YPASEO.md. Evil's list cursor: a ring drawn over the row under the cursor in
// the sidebar, the file tree or the changed files. It follows the row's rectangle from outside
// (scroll, resize, re-render), clipped to the list's visible area, so upstream rows stay
// untouched and the app's own hover and selection styles show beside it. Mounting it also starts
// the navigation watchers (engine/nav-watch.web.ts).
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { cursorRow } from "../commands/list-adapters.web";
import { useEvilNavStore } from "../engine/nav-store";
import { attachEvilNav } from "../engine/nav-watch.web";
import { useEvilUiStore } from "../engine/store";

interface RingRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function sameRect(a: RingRect | null, b: RingRect | null): boolean {
  return (
    a?.left === b?.left && a?.top === b?.top && a?.width === b?.width && a?.height === b?.height
  );
}

/** The cursor row's rectangle, clipped to the box that scrolls it, or null when out of view. */
function measure(): { rect: RingRect; row: HTMLElement; scroller: HTMLElement | null } | null {
  if (useEvilUiStore.getState().mode === "raw") {
    return null;
  }
  const at = cursorRow();
  if (!at) {
    return null;
  }
  const scroller = at.view.adapter.scroller();
  const row = at.row.getBoundingClientRect();
  const clip = scroller?.getBoundingClientRect() ?? null;
  const top = Math.max(row.top, clip?.top ?? row.top);
  const bottom = Math.min(row.bottom, clip?.bottom ?? row.bottom);
  if (bottom - top < 4 || row.width <= 0) {
    return null;
  }
  return {
    rect: { left: row.left + 2, top: top + 1, width: row.width - 4, height: bottom - top - 2 },
    row: at.row,
    scroller,
  };
}

export function EvilCursorRing() {
  const [rect, setRect] = useState<RingRect | null>(null);

  useEffect(() => attachEvilNav(), []);

  useEffect(() => {
    let frame = 0;
    let observedRow: HTMLElement | null = null;
    let observedScroller: HTMLElement | null = null;
    const resize = new ResizeObserver(() => schedule());
    const mutations = new MutationObserver(() => schedule());
    function observe(row: HTMLElement | null, scroller: HTMLElement | null) {
      if (row !== observedRow) {
        if (observedRow) resize.unobserve(observedRow);
        if (row) resize.observe(row);
        observedRow = row;
      }
      if (scroller !== observedScroller) {
        mutations.disconnect();
        if (scroller) mutations.observe(scroller, { childList: true, subtree: true });
        observedScroller = scroller;
      }
    }
    function update() {
      frame = 0;
      const next = measure();
      observe(next?.row ?? null, next?.scroller ?? null);
      const nextRect = next?.rect ?? null;
      setRect((previous) => (sameRect(previous, nextRect) ? previous : nextRect));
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
      resize.disconnect();
      mutations.disconnect();
      unsubscribeNav();
      unsubscribeUi();
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const style = useMemo(
    () =>
      rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : undefined,
    [rect],
  );
  if (!rect) {
    return null;
  }
  return createPortal(
    <div className="ev-cursor-ring" data-testid="ypaseo-evil-cursor-ring" style={style} />,
    document.getElementById("overlay-root") ?? document.body,
  );
}
