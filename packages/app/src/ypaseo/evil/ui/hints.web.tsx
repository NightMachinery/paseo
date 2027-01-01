// YPaseo fork: see YPASEO.md. Paint only in the overlay. Narrowing filters
// the captured placements, so deleting a letter restores the identical scene.
import { useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { repositionHints } from "../commands/hints.web";
import type { HintFamily } from "../commands/hint-family";
import { useEvilNavStore, type EvilHintMark } from "../engine/nav-store";
import { followHintTargets } from "./hint-tags.web";
import { HINT_TAG_HEIGHT as H, type HintTagPlace } from "./hint-placement";

const marks: Record<HintFamily, string> = {
  general: "",
  navigate: "M-1.5 -2.5 L1 0 -1.5 2.5",
  compose: "M2.5 2 V0 H-2.5 M-0.5 -2 L-2.5 0 -0.5 2",
  menu: "M-2 -2 H2 M-2 0 H2 M-2 2 H2",
  media: "M-1.5 0 a1.5 1.5 0 1 0 3 0 a1.5 1.5 0 1 0 -3 0",
  close: "M-2 -2 L2 2 M2 -2 L-2 2",
  destructive: "M-2 -2 L2 2 M2 -2 L-2 2",
};

function shape(family: HintFamily, w: number) {
  switch (family) {
    case "navigate":
      return <path d={`M.5 .5 H${w - 4} L${w - 0.5} 9 ${w - 4} 17.5 H.5 Z`} />;
    case "destructive":
      return <path d={`M4 .5 H${w - 4} l3.5 3.5 v10 l-3.5 3.5 H4 L.5 14 V4 Z`} />;
    case "compose":
      return (
        <path
          d={`M3 .5 H${w - 3} q2.5 0 2.5 2.5 v9 q0 2.5 -2.5 2.5 H9 L5 17.5 V14.5 H3 Q.5 14.5 .5 12 V3 Q.5 .5 3 .5 Z`}
        />
      );
    case "close":
      return <rect x={1} y={1} width={w - 2} height={H - 2} rx={4} strokeWidth={2} />;
    default:
      return (
        <rect
          x={0.5}
          y={0.5}
          width={w - 1}
          height={H - 1}
          rx={{ menu: 0, media: 9, general: 3 }[family]}
        />
      );
  }
}

function HintTag({
  mark,
  spot,
  typed,
  rtl,
}: {
  mark: EvilHintMark;
  spot: HintTagPlace;
  typed: string;
  rtl: boolean;
}) {
  const { width, x, y, compact } = spot;
  const { family, label } = mark;
  const symbol = !compact && family !== "general";
  const style = useMemo(
    () => ({
      left: x,
      top: y,
      width,
      paddingInlineStart: symbol ? 6 : 0,
      paddingBottom: family === "compose" ? 3 : 0,
      direction: rtl ? ("rtl" as const) : ("ltr" as const),
    }),
    [x, y, width, symbol, family, rtl],
  );
  return (
    <span
      className="ev-hint"
      style={style}
      data-family={family}
      data-testid={`ypaseo-evil-hint-${label}`}
      data-target-x={mark.x}
      data-target-y={mark.y}
    >
      <svg
        width={width}
        height={H}
        fill="var(--ev-hint-fill)"
        stroke="var(--ev-hint-edge)"
        strokeLinejoin="round"
      >
        <g transform={rtl ? `translate(${width} 0) scale(-1 1)` : undefined}>
          {shape(family, width)}
          {symbol && (
            <path
              transform={`translate(5 ${family === "compose" ? 7.5 : 9})`}
              d={marks[family]}
              strokeWidth={1.3}
              strokeLinecap="round"
              fill={family === "media" ? "var(--ev-hint-edge)" : "none"}
            />
          )}
        </g>
      </svg>
      <span dir="ltr">
        <b>{label.slice(0, typed.length)}</b>
        {label.slice(typed.length)}
      </span>
    </span>
  );
}

function Connector({
  spot,
  typed,
  family,
}: {
  spot: HintTagPlace;
  typed: string;
  family: HintFamily;
}) {
  const { line, target } = spot;
  return (
    <g data-family={family} stroke="var(--ev-hint-edge)" fill="none">
      {typed && (
        <rect
          x={target.left}
          y={target.top}
          width={target.right - target.left}
          height={target.bottom - target.top}
          rx={3}
          strokeWidth={1.5}
        />
      )}
      {line && (
        <>
          <line
            x1={line.from.x}
            y1={line.from.y}
            x2={line.to.x}
            y2={line.to.y}
            stroke="var(--ev-hint-outline)"
            strokeWidth={3}
          />
          <line x1={line.from.x} y1={line.from.y} x2={line.to.x} y2={line.to.y} strokeWidth={1.3} />
          <circle
            cx={line.to.x}
            cy={line.to.y}
            r={2.2}
            stroke="var(--ev-hint-outline)"
            fill="var(--ev-hint-edge)"
          />
        </>
      )}
    </g>
  );
}

export function EvilHints() {
  const hints = useEvilNavStore((state) => state.hints);
  const open = Boolean(hints);
  useLayoutEffect(() => (open ? followHintTargets(repositionHints) : undefined), [open]);
  if (!hints) return null;
  const { typed, rtl } = hints;
  const shown = hints.marks.flatMap((mark, i) => {
    const spot = hints.places[i];
    return spot && mark.label.startsWith(typed) ? [{ mark, spot }] : [];
  });
  return createPortal(
    <div className="ev-hints" data-testid="ypaseo-evil-hints" aria-hidden="true">
      <svg width="100%" height="100%">
        {shown.map(({ mark, spot }) => (
          <Connector key={mark.label} spot={spot} typed={typed} family={mark.family} />
        ))}
      </svg>
      {shown.map(({ mark, spot }) => (
        <HintTag key={mark.label} mark={mark} spot={spot} typed={typed} rtl={rtl} />
      ))}
    </div>,
    // Not in the overlay root, which an open image covers.
    document.body,
  );
}
