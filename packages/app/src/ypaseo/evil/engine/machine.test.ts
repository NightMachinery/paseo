import { describe, expect, it } from "vitest";
import { buildKeymap } from "../keymap/effective";
import { readKeyFile, type MapName } from "../keymap/keyfile";
import {
  captureKind,
  ESCAPE_COMMAND,
  IDLE,
  MAX_COUNT,
  step,
  type EvilMode,
  type MachineEnv,
  type MachineState,
  type MachineStep,
} from "./machine";

const KEYMAP = buildKeymap({
  base: readKeyFile(`{:localleader ["," "SPC m"]
    :normal {"M-x" :m-x "ESC" :escape "SPC b k" :buffer-kill "SPC b n" :buffer-next
             "g t" :tab-next "j" :scroll-down "i" :insert "C-c" :agent-stop
             "g g" :scroll-top "G" :scroll-bottom}
    :chat {"j" :chat-down}
    :insert {"M-x" :m-x "C-c" :agent-stop}
    :raw {"C-\\\\ C-n" :escape}
    :agent {"s" :agent-stop}}`),
  user: null,
  commands: new Set([
    "m-x",
    "escape",
    "buffer-kill",
    "buffer-next",
    "tab-next",
    "scroll-down",
    "chat-down",
    "insert",
    "agent-stop",
    "scroll-top",
    "scroll-bottom",
  ]),
});

const REPEATABLE = new Set(["scroll-down", "chat-down", "tab-next", "buffer-next"]);
const TAKES_COUNT = new Set(["scroll-top", "scroll-bottom", "tab-next"]);

function env(partial: {
  mode?: EvilMode;
  stack?: MapName[];
  contexts?: MapName[];
  needs?: Record<string, string>;
}): MachineEnv {
  return {
    mode: partial.mode ?? "normal",
    keymap: KEYMAP,
    stack: partial.stack ?? ["normal"],
    contexts: partial.contexts ?? [],
    need: (command) => partial.needs?.[command] ?? null,
    isRepeatable: (command) => REPEATABLE.has(command),
    takesCount: (command) => TAKES_COUNT.has(command),
  };
}

/** Feeds strokes in order, returning every step. */
function feed(machineEnv: MachineEnv, strokes: string[], start: MachineState = IDLE) {
  const steps: MachineStep[] = [];
  let state = start;
  for (const stroke of strokes) {
    const next = step(machineEnv, state, { stroke, repeat: false });
    steps.push(next);
    state = next.state;
  }
  return steps;
}

function last(steps: MachineStep[]): MachineStep {
  return steps[steps.length - 1];
}

describe("step", () => {
  it("runs a one-stroke command and a sequence", () => {
    expect(last(feed(env({}), ["j"])).effect).toEqual({
      kind: "run",
      command: "scroll-down",
      count: 1,
    });
    const steps = feed(env({}), ["g", "t"]);
    expect(steps[0]).toMatchObject({ consumed: true, effect: { kind: "pending" } });
    expect(steps[0].state.pending).toEqual(["g"]);
    expect(steps[1]).toMatchObject({
      consumed: true,
      effect: { kind: "run", command: "tab-next" },
      state: IDLE,
    });
  });

  it("passes an unbound first key on to the page", () => {
    expect(last(feed(env({}), ["q"]))).toMatchObject({ consumed: false, effect: null });
  });

  it("applies counts to repeatable commands only, capped at 999", () => {
    expect(last(feed(env({}), ["3", "j"])).effect).toMatchObject({
      command: "scroll-down",
      count: 3,
    });
    expect(last(feed(env({}), ["1", "0", "j"])).effect).toMatchObject({ count: 10 });
    expect(last(feed(env({}), ["9", "9", "9", "9", "j"])).effect).toMatchObject({
      count: MAX_COUNT,
    });
    expect(last(feed(env({}), ["3", "SPC", "b", "k"])).effect).toMatchObject({
      command: "buffer-kill",
      count: 1,
    });
    expect(last(feed(env({}), ["0"]))).toMatchObject({ consumed: false });
  });

  it("gives a command that takes a count the typed count, or 0 without one", () => {
    expect(last(feed(env({}), ["5", "G"])).effect).toEqual({
      kind: "run",
      command: "scroll-bottom",
      count: 5,
    });
    expect(last(feed(env({}), ["1", "2", "g", "g"])).effect).toMatchObject({
      command: "scroll-top",
      count: 12,
    });
    expect(last(feed(env({}), ["G"])).effect).toMatchObject({ command: "scroll-bottom", count: 0 });
    expect(last(feed(env({}), ["g", "g"])).effect).toMatchObject({ count: 0 });
  });

  it("keeps a count across a pending prefix", () => {
    const steps = feed(env({}), ["2", "g"]);
    expect(last(steps).state).toMatchObject({ count: "2", pending: ["g"] });
    expect(last(feed(env({}), ["t"], last(steps).state)).effect).toMatchObject({ count: 2 });
  });

  it("gives a repeatable command that takes a count the count, not a repeat", () => {
    // tab-next is both: 3gt goes to tab 3, gt (count 0) to the next tab.
    expect(last(feed(env({}), ["3", "g", "t"])).effect).toMatchObject({
      command: "tab-next",
      count: 3,
    });
    expect(last(feed(env({}), ["g", "t"])).effect).toMatchObject({
      command: "tab-next",
      count: 0,
    });
  });

  it("swallows and reports an unknown ending instead of running its last key", () => {
    const steps = feed(env({}), ["SPC", "b", "q"]);
    expect(last(steps)).toMatchObject({
      consumed: true,
      state: IDLE,
      effect: { kind: "report", text: "SPC b q is undefined" },
    });
  });

  it("steps back one stroke with DEL and cancels with ESC, C-g and C-[", () => {
    const back = feed(env({}), ["SPC", "b", "DEL"]);
    expect(last(back).state.pending).toEqual(["SPC"]);
    expect(last(feed(env({}), ["SPC", "DEL"]))).toMatchObject({
      state: IDLE,
      effect: { kind: "cancelled" },
    });
    for (const escape of ["ESC", "C-g", "C-["]) {
      expect(last(feed(env({}), ["3", "SPC", escape]))).toMatchObject({
        consumed: true,
        state: IDLE,
        effect: { kind: "cancelled" },
      });
    }
  });

  it("runs the escape ladder when idle in Normal and Insert, not in a terminal", () => {
    const escape = { kind: "run", command: ESCAPE_COMMAND, count: 1 };
    expect(last(feed(env({}), ["ESC"])).effect).toEqual(escape);
    expect(last(feed(env({ mode: "insert", stack: ["insert"] }), ["C-["])).effect).toEqual(escape);
    expect(last(feed(env({ mode: "raw", stack: ["raw"] }), ["ESC"]))).toMatchObject({
      consumed: false,
    });
    expect(last(feed(env({ mode: "raw", stack: ["raw"] }), ["C-\\", "C-n"])).effect).toEqual(
      escape,
    );
  });

  it("never reads plain keys in Insert, but reads modified chords", () => {
    const insert = env({ mode: "insert", stack: ["insert"] });
    expect(last(feed(insert, ["j"]))).toMatchObject({ consumed: false });
    expect(last(feed(insert, ["3"]))).toMatchObject({ consumed: false });
    expect(last(feed(insert, ["M-x"])).effect).toMatchObject({ command: "m-x" });
  });

  it("freezes the maps at the first stroke", () => {
    const first = feed(env({ stack: ["normal"] }), ["g"]);
    const later = env({ stack: ["chat", "normal"], contexts: ["agent"] });
    expect(last(feed(later, ["t"], last(first).state)).effect).toMatchObject({
      command: "tab-next",
    });
  });

  it("lets a region map shadow Normal", () => {
    expect(last(feed(env({ stack: ["chat", "normal"] }), ["j"])).effect).toMatchObject({
      command: "chat-down",
    });
  });

  it("reaches context maps through every localleader", () => {
    const agent = env({ contexts: ["agent"] });
    expect(last(feed(agent, [",", "s"])).effect).toMatchObject({ command: "agent-stop" });
    expect(last(feed(agent, ["SPC", "m", "s"])).effect).toMatchObject({ command: "agent-stop" });
  });

  it("swallows the key after the localleader when no context applies", () => {
    const steps = feed(env({}), [",", "j"]);
    expect(steps[0]).toMatchObject({
      consumed: true,
      effect: { kind: "report", text: "No local keys here" },
    });
    expect(steps[1]).toMatchObject({
      consumed: true,
      effect: { kind: "report", text: ", j: no local keys here" },
    });
  });

  it("reports what a command needs instead of running it", () => {
    const needs = env({ needs: { "tab-next": "Needs a workspace" } });
    expect(last(feed(needs, ["g", "t"])).effect).toEqual({
      kind: "report",
      text: "Needs a workspace",
    });
  });

  it("repeats a held repeatable key, swallows a held non-repeatable one and held prefixes", () => {
    const held = (stroke: string, state: MachineState = IDLE) =>
      step(env({}), state, { stroke, repeat: true });
    expect(held("j").effect).toMatchObject({ command: "scroll-down" });
    expect(held("C-c")).toMatchObject({ consumed: true, effect: null });
    const pending = feed(env({}), ["g"]);
    expect(held("g", last(pending).state)).toMatchObject({ consumed: true, effect: null });
  });
});

describe("captureKind", () => {
  it("shows LEADER for SPC and LOCAL only once a whole localleader is typed", () => {
    expect(captureKind(KEYMAP, [])).toBe(null);
    expect(captureKind(KEYMAP, ["SPC"])).toBe("leader");
    expect(captureKind(KEYMAP, ["SPC", "b"])).toBe("leader");
    expect(captureKind(KEYMAP, ["SPC", "m"])).toBe("local");
    expect(captureKind(KEYMAP, [","])).toBe("local");
    expect(captureKind(KEYMAP, ["g"])).toBe("prefix");
  });
});
