import { describe, expect, it } from "vitest";
import {
  IDLE,
  ladderRowAt,
  reduceLadder,
  type LadderEvent,
  type LadderGeometry,
  type LadderPhase,
  type LadderStep,
} from "./gesture";

const geometry: LadderGeometry = { firstRowOffset: 28, rowHeight: 50, rowCount: 5 };

function run(events: LadderEvent[], from: LadderPhase = IDLE): LadderStep[] {
  const steps: LadderStep[] = [];
  let phase = from;
  for (const event of events) {
    const step = reduceLadder(phase, event);
    steps.push(step);
    phase = step.phase;
  }
  return steps;
}

const up = (px: number): LadderEvent => ({ type: "move", dy: -px, geometry });

describe("ladderRowAt", () => {
  it("is null on the button and counts rows upwards", () => {
    expect(ladderRowAt(0, geometry)).toBeNull();
    expect(ladderRowAt(10, geometry)).toBeNull();
    expect(ladderRowAt(-27, geometry)).toBeNull();
    expect(ladderRowAt(-28, geometry)).toBe(0);
    expect(ladderRowAt(-77, geometry)).toBe(0);
    expect(ladderRowAt(-78, geometry)).toBe(1);
    expect(ladderRowAt(-1000, geometry)).toBe(4);
    expect(ladderRowAt(-1000, { ...geometry, rowCount: 0 })).toBeNull();
  });
});

describe("reduceLadder", () => {
  it("opens on hold and ticks once per row passed", () => {
    const steps = run([{ type: "hold" }, up(5), up(30), up(40), up(80), up(130)]);
    expect(steps.map((step) => step.effect)).toEqual([
      { kind: "open" },
      null,
      { kind: "tick", row: 0 },
      null,
      { kind: "tick", row: 1 },
      { kind: "tick", row: 2 },
    ]);
  });

  it("releasing on a row closes there", () => {
    const steps = run([{ type: "hold" }, up(90), { type: "release" }]);
    expect(steps.at(-1)).toEqual({ phase: IDLE, effect: { kind: "close", row: 1 } });
  });

  it("releasing back on the button after visiting a row cancels", () => {
    const steps = run([{ type: "hold" }, up(90), up(0), { type: "release" }]);
    expect(steps[2]?.effect).toEqual({ kind: "tick", row: null });
    expect(steps.at(-1)).toEqual({ phase: IDLE, effect: { kind: "close", row: null } });
  });

  it("a hold without dragging leaves the ladder open; a tapped row closes there", () => {
    const steps = run([{ type: "hold" }, up(3), { type: "release" }, { type: "tapRow", row: 3 }]);
    expect(steps[2]).toEqual({ phase: { kind: "open" }, effect: null });
    expect(steps[3]).toEqual({ phase: IDLE, effect: { kind: "close", row: 3 } });
  });

  it("an open ladder closes on dismiss and ignores moves and releases", () => {
    const open: LadderPhase = { kind: "open" };
    expect(reduceLadder(open, up(200))).toEqual({ phase: open, effect: null });
    expect(reduceLadder(open, { type: "release" })).toEqual({ phase: open, effect: null });
    expect(reduceLadder(open, { type: "dismiss" })).toEqual({
      phase: IDLE,
      effect: { kind: "close", row: null },
    });
  });

  it("a cancelled touch closes without going anywhere", () => {
    const steps = run([{ type: "hold" }, up(200), { type: "cancel" }]);
    expect(steps.at(-1)).toEqual({ phase: IDLE, effect: { kind: "close", row: null } });
  });

  it("idle ignores everything but hold", () => {
    for (const event of [
      up(100),
      { type: "release" },
      { type: "cancel" },
      { type: "dismiss" },
    ] as const) {
      expect(reduceLadder(IDLE, event)).toEqual({ phase: IDLE, effect: null });
    }
    expect(reduceLadder(IDLE, { type: "tapRow", row: 1 })).toEqual({ phase: IDLE, effect: null });
  });
});
