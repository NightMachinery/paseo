// YPaseo fork: see YPASEO.md. The hint tags: one amber tag at the top-left of each target, the
// typed prefix marked, non-matching tags hidden. Positioned overlays in #overlay-root, so nothing
// is inserted into upstream DOM. The state is commands/hints.web.ts's, in the nav store.
import { useMemo } from "react";
import { createPortal } from "react-dom";
import { useEvilNavStore, type EvilHintMark } from "../engine/nav-store";

function HintTag({ mark, typed }: { mark: EvilHintMark; typed: string }) {
  const style = useMemo(() => ({ left: mark.x, top: mark.y }), [mark.x, mark.y]);
  return (
    <span className="ev-hint" style={style} data-testid={`ypaseo-evil-hint-${mark.label}`}>
      <b>{mark.label.slice(0, typed.length)}</b>
      {mark.label.slice(typed.length)}
    </span>
  );
}

function overlayRoot(): HTMLElement {
  return document.getElementById("overlay-root") ?? document.body;
}

export function EvilHints() {
  const hints = useEvilNavStore((state) => state.hints);
  if (!hints) {
    return null;
  }
  const shown = hints.marks.filter((mark) => mark.label.startsWith(hints.typed));
  return createPortal(
    <div className="ev-hints" data-testid="ypaseo-evil-hints" aria-hidden="true">
      {shown.map((mark) => (
        <HintTag key={mark.label} mark={mark} typed={hints.typed} />
      ))}
    </div>,
    overlayRoot(),
  );
}
