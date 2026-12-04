// YPaseo fork: see YPASEO.md. A thin accent line along the top of the region Normal-mode keys act
// on (sidebar, focused split pane, explorer). It follows the region's rectangle from outside, so
// upstream components stay untouched.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { regionElement } from "../engine/focus.web";
import { useEvilUiStore } from "../engine/store";

interface LineRect {
  left: number;
  top: number;
  width: number;
}

function sameRect(a: LineRect | null, b: LineRect | null): boolean {
  return a?.left === b?.left && a?.top === b?.top && a?.width === b?.width;
}

function measure(): LineRect | null {
  const element = regionElement(useEvilUiStore.getState().region);
  if (!element) {
    return null;
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return { left: rect.left, top: rect.top, width: rect.width };
}

export function EvilRegionLine() {
  const [rect, setRect] = useState<LineRect | null>(null);
  const mode = useEvilUiStore((state) => state.mode);

  useEffect(() => {
    let frame = 0;
    let observed: HTMLElement | null = null;
    const observer = new ResizeObserver(() => schedule());
    function update() {
      frame = 0;
      const element = regionElement(useEvilUiStore.getState().region);
      if (element !== observed) {
        if (observed) observer.unobserve(observed);
        if (element) observer.observe(element);
        observed = element;
      }
      const next = measure();
      setRect((previous) => (sameRect(previous, next) ? previous : next));
    }
    function schedule() {
      if (!frame) {
        frame = requestAnimationFrame(update);
      }
    }
    const unsubscribeUi = useEvilUiStore.subscribe(schedule);
    const unsubscribeLayout = useWorkspaceLayoutStore.subscribe(schedule);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      unsubscribeUi();
      unsubscribeLayout();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const style = useMemo(
    () => (rect ? { left: rect.left, top: rect.top, width: rect.width } : undefined),
    [rect],
  );
  if (!rect || mode === "raw") {
    return null;
  }
  return createPortal(
    <div className="ev-region-line" data-testid="ypaseo-evil-region-line" style={style} />,
    document.body,
  );
}
