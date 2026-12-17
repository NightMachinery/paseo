// YPaseo fork: see YPASEO.md ("Workspace switcher"). The switcher button's gesture, as a pure
// state machine the component feeds with touch events:
//
// - A tap (released before the hold time) goes to the last workspace; the component handles it.
// - Holding HOLD_MS opens the ladder above the button with the finger still down ("dragging").
//   Moving up walks the rows; each new row is a haptic tick and the button names the target.
// - Releasing on a row goes there. Releasing back on the button after visiting a row cancels.
//   Releasing without ever leaving the button keeps the ladder open ("open") for tapping rows.
// - In "open", a tapped row goes there; a tap elsewhere, the button or Back closes it.

/** How long a press must be held before the ladder opens. */
export const HOLD_MS = 250;

export interface LadderGeometry {
  /** From the button's centre (where the drag starts) to the bottom edge of row 0. */
  firstRowOffset: number;
  rowHeight: number;
  rowCount: number;
}

/**
 * The row under the finger for an upward drag of `-dy` px from the button's centre; null while
 * the finger is still on the button (below row 0). Above the top row it stays on the top row.
 */
export function ladderRowAt(dy: number, geometry: LadderGeometry): number | null {
  const up = -dy - geometry.firstRowOffset;
  if (up < 0 || geometry.rowCount <= 0) return null;
  return Math.min(Math.floor(up / geometry.rowHeight), geometry.rowCount - 1);
}

export type LadderPhase =
  | { kind: "idle" }
  /** Finger down, ladder up. `row` is under the finger (null: on the button). */
  | { kind: "dragging"; row: number | null; leftButton: boolean }
  /** Finger up, ladder still up, rows tappable. */
  | { kind: "open" };

export const IDLE: LadderPhase = { kind: "idle" };

export type LadderEvent =
  | { type: "hold" }
  | { type: "move"; dy: number; geometry: LadderGeometry }
  | { type: "release" }
  /** The system took the touch (a scroll, a back gesture). */
  | { type: "cancel" }
  | { type: "tapRow"; row: number }
  | { type: "dismiss" };

export type LadderEffect =
  /** The ladder opened: freeze the order, buzz once. */
  | { kind: "open" }
  /** The finger reached another row (or came back to the button: row null). */
  | { kind: "tick"; row: number | null }
  /** Close the ladder on this row (null: stay). */
  | { kind: "close"; row: number | null }
  | null;

export interface LadderStep {
  phase: LadderPhase;
  effect: LadderEffect;
}

export function reduceLadder(phase: LadderPhase, event: LadderEvent): LadderStep {
  switch (event.type) {
    case "hold":
      if (phase.kind !== "idle") return { phase, effect: null };
      return {
        phase: { kind: "dragging", row: null, leftButton: false },
        effect: { kind: "open" },
      };
    case "move": {
      if (phase.kind !== "dragging") return { phase, effect: null };
      const row = ladderRowAt(event.dy, event.geometry);
      if (row === phase.row) return { phase, effect: null };
      return {
        phase: { kind: "dragging", row, leftButton: phase.leftButton || row !== null },
        effect: { kind: "tick", row },
      };
    }
    case "release":
      if (phase.kind !== "dragging") return { phase, effect: null };
      if (phase.row !== null) return { phase: IDLE, effect: { kind: "close", row: phase.row } };
      if (phase.leftButton) return { phase: IDLE, effect: { kind: "close", row: null } };
      return { phase: { kind: "open" }, effect: null };
    case "cancel":
      if (phase.kind !== "dragging") return { phase, effect: null };
      return { phase: IDLE, effect: { kind: "close", row: null } };
    case "tapRow":
      if (phase.kind !== "open") return { phase, effect: null };
      return { phase: IDLE, effect: { kind: "close", row: event.row } };
    case "dismiss":
      if (phase.kind === "idle") return { phase, effect: null };
      return { phase: IDLE, effect: { kind: "close", row: null } };
  }
}
