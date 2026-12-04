// YPaseo fork: see YPASEO.md. The hint tags: one amber tag beside each target (hint-tags.web.ts
// places them and keeps them on their targets when the page scrolls), the typed prefix marked,
// non-matching tags hidden. Positioned overlays in #overlay-root, so nothing is inserted into
// upstream DOM. The state is commands/hints.web.ts's, in the nav store.
import { useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useEvilNavStore, type EvilHintMark } from "../engine/nav-store";
import { followHintTargets, useHintTagsStore, type HintTagSpot } from "./hint-tags.web";

function HintTag({ mark, spot, typed }: { mark: EvilHintMark; spot: HintTagSpot; typed: string }) {
  const style = useMemo(() => ({ left: spot.x, top: spot.y }), [spot.x, spot.y]);
  return (
    <span
      className="ev-hint"
      style={style}
      data-testid={`ypaseo-evil-hint-${mark.label}`}
      // The target's corner, as the command recorded it: tests find a target's tag by it.
      data-target-x={mark.x}
      data-target-y={mark.y}
    >
      <b>{mark.label.slice(0, typed.length)}</b>
      {mark.label.slice(typed.length)}
    </span>
  );
}

function overlayRoot(): HTMLElement {
  return document.getElementById("overlay-root") ?? document.body;
}

/** Places the tags of the open hints and keeps them on their targets until the hints close. */
function useFollowTargets(marks: readonly EvilHintMark[] | null): void {
  useLayoutEffect(() => (marks ? followHintTargets(marks) : undefined), [marks]);
}

export function EvilHints() {
  const hints = useEvilNavStore((state) => state.hints);
  const placedFor = useHintTagsStore((state) => state.marks);
  const spots = useHintTagsStore((state) => state.spots);
  useFollowTargets(hints?.marks ?? null);
  if (!hints || placedFor !== hints.marks) {
    return null;
  }
  const shown = hints.marks.flatMap((mark) => {
    const spot = spots.get(mark.label);
    return spot && mark.label.startsWith(hints.typed) ? [{ mark, spot }] : [];
  });
  return createPortal(
    <div className="ev-hints" data-testid="ypaseo-evil-hints" aria-hidden="true">
      {shown.map(({ mark, spot }) => (
        <HintTag key={mark.label} mark={mark} spot={spot} typed={hints.typed} />
      ))}
    </div>,
    overlayRoot(),
  );
}
