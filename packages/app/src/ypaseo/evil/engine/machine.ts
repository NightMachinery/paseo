// YPaseo fork: see YPASEO.md. Evil's key sequence state machine, pure: a stroke and a snapshot of
// the environment in, the next state and one effect out. The DOM side (controller.web.ts) builds
// the snapshot, carries out the effect and consumes the key when `consumed` is true.
//
// The rules are the evilify skill's (references/key-architecture.md):
// - the active maps are frozen at the first stroke of a sequence;
// - DEL inside a sequence steps back one stroke;
// - an unknown ending is swallowed and reported, never passed on;
// - a bound command that does not apply here reports its need;
// - a count applies only to repeatable commands and those that take one, and stops at 999;
// - the localleader always starts a sequence, so with nothing open that has local keys the next
//   key is swallowed with a notice instead of running a Normal-mode command.

import { isModifiedStroke } from "../keymap/chord";
import { effective, lookup, startsWith, type EffectiveMap, type Keymap } from "../keymap/effective";
import { GLOBAL_MAP, type MapName } from "../keymap/keyfile";

export const MAX_COUNT = 999;

/**
 * - normal: keys are commands;
 * - insert: a text box has focus; only chords starting with C-, M- or s- are read;
 * - raw: a terminal, a vim-mode editor or a web page owns every plain key, Escape included;
 * - dialog: a stock dialog or menu is open and passed the key on.
 */
export type EvilMode = "normal" | "insert" | "raw" | "dialog";

export type CaptureKind = "leader" | "local" | "prefix";

export interface MachineState {
  count: string;
  pending: readonly string[];
  /** The effective map the sequence started with. */
  frozen: EffectiveMap | null;
}

export const IDLE: MachineState = { count: "", pending: [], frozen: null };

/** Whether a command can run here: null when it can, else what it needs. */
export type Applicability = string | null;

export interface MachineEnv {
  mode: EvilMode;
  keymap: Keymap;
  /** The mode and region maps, most specific first. */
  stack: readonly MapName[];
  /** The context maps for what is open, most specific first; reached through the localleader. */
  contexts: readonly MapName[];
  need(command: string): Applicability;
  isRepeatable(command: string): boolean;
  /** Whether a typed count is the command's argument (0 when none was typed), not a repeat. */
  takesCount?(command: string): boolean;
  /** Whether a command that does not apply leaves its single key to the focused element. */
  passesWhenUnavailable?(command: string): boolean;
}

export interface StrokeInput {
  stroke: string;
  /** A key held down, sending repeated keydowns. */
  repeat: boolean;
}

export type MachineEffect =
  | { kind: "run"; command: string; count: number }
  | { kind: "report"; text: string }
  /** A sequence started or grew; which-key may open after a pause. */
  | { kind: "pending" }
  /** A sequence or count was cancelled by an escape key. */
  | { kind: "cancelled" };

export interface MachineStep {
  state: MachineState;
  consumed: boolean;
  effect: MachineEffect | null;
}

const ESCAPE_STROKES: ReadonlySet<string> = new Set(["ESC", "C-g", "C-["]);
export const ESCAPE_COMMAND = "escape";

function pass(state: MachineState): MachineStep {
  return { state, consumed: false, effect: null };
}

function swallow(state: MachineState, effect: MachineEffect | null): MachineStep {
  return { state, consumed: true, effect };
}

/** What an environment says about commands, the part that does not depend on the mode. */
export type CommandEnv = Omit<MachineEnv, "mode" | "stack" | "contexts">;

/**
 * The environment with modal keys off: only :global is read. Every surface then types its plain
 * keys, so evil reads it as a raw surface: plain keys and the escape keys stay the app's.
 */
export function globalOnlyEnv(commands: CommandEnv): MachineEnv {
  return { ...commands, mode: "raw", stack: [GLOBAL_MAP], contexts: [] };
}

/** The effective map for the environment: contexts (under the localleader) above the stack. */
export function effectiveFor(env: MachineEnv): EffectiveMap {
  const contexts = env.mode === "normal" ? env.contexts : [];
  return effective(env.keymap, [...contexts, ...env.stack]);
}

/** Which capture a pending sequence is in, for the status line. */
export function captureKind(keymap: Keymap, pending: readonly string[]): CaptureKind | null {
  if (pending.length === 0) {
    return null;
  }
  const local = keymap.localleader.some((leader) => {
    const leaderSeq = leader.split(" ");
    return (
      pending.length >= leaderSeq.length && leaderSeq.every((stroke, i) => pending[i] === stroke)
    );
  });
  if (local) {
    return "local";
  }
  return pending[0] === "SPC" ? "leader" : "prefix";
}

function isLocalleaderPrefix(keymap: Keymap, seq: readonly string[]): boolean {
  return keymap.localleader.some((leader) => {
    const leaderSeq = leader.split(" ");
    return seq.length <= leaderSeq.length && seq.every((stroke, i) => leaderSeq[i] === stroke);
  });
}

function afterLocalleader(keymap: Keymap, seq: readonly string[]): boolean {
  return keymap.localleader.some((leader) => startsWith(seq, leader.split(" ")));
}

function countValue(count: string): number {
  if (!count) {
    return 1;
  }
  return Math.min(MAX_COUNT, parseInt(count, 10));
}

// A command that takes a count gets it as its argument even when a held key also repeats it
// (`3gt` goes to tab 3; holding a key bound to tab-next still steps).
function runCount(env: MachineEnv, command: string, count: string): number {
  if (env.takesCount?.(command)) {
    return count ? countValue(count) : 0;
  }
  if (env.isRepeatable(command)) {
    return countValue(count);
  }
  return 1;
}

function stepBack(state: MachineState): MachineStep {
  const pending = state.pending.slice(0, -1);
  if (pending.length === 0) {
    return swallow({ ...IDLE, count: state.count }, { kind: "cancelled" });
  }
  return swallow({ ...state, pending }, { kind: "pending" });
}

function runHit(input: {
  env: MachineEnv;
  state: MachineState;
  command: string;
  repeat: boolean;
}): MachineStep {
  const { env, state, command, repeat } = input;
  if (repeat && !env.isRepeatable(command)) {
    return swallow(IDLE, null);
  }
  const need = env.need(command);
  if (need !== null && isIdle(state) && env.passesWhenUnavailable?.(command)) {
    return pass(IDLE);
  }
  if (need !== null) {
    return swallow(IDLE, { kind: "report", text: need });
  }
  return swallow(IDLE, { kind: "run", command, count: runCount(env, command, state.count) });
}

function undefinedEnding(env: MachineEnv, seq: readonly string[], hasContexts: boolean) {
  const keys = seq.join(" ");
  if (afterLocalleader(env.keymap, seq) && !hasContexts) {
    return swallow(IDLE, { kind: "report", text: `${keys}: no local keys here` });
  }
  return swallow(IDLE, { kind: "report", text: `${keys} is undefined` });
}

function isIdle(state: MachineState): boolean {
  return state.pending.length === 0 && state.count === "";
}

/** Escape, C-g and C-[: cancel a pending sequence, or run the escape ladder when idle. */
function escapeStep(env: MachineEnv, state: MachineState, stroke: string): MachineStep | null {
  const isEscape = ESCAPE_STROKES.has(stroke) && !(env.mode === "raw" && stroke === "C-[");
  if (!isEscape) {
    return null;
  }
  if (!isIdle(state) && env.mode !== "raw") {
    return swallow(IDLE, { kind: "cancelled" });
  }
  // The escape keys back out one step at a time (controller.web.ts's ladder), in Normal mode and
  // out of a text box; a terminal keeps them, and a stock dialog that passed one on keeps it too.
  const ownsEscape = env.mode === "normal" || env.mode === "insert";
  if (isIdle(state) && ownsEscape) {
    return swallow(IDLE, { kind: "run", command: ESCAPE_COMMAND, count: 1 });
  }
  return null;
}

/** DEL inside a sequence, a held key, typing in a text box, and count digits. */
function preludeStep(env: MachineEnv, state: MachineState, input: StrokeInput): MachineStep | null {
  const { stroke, repeat } = input;
  const pending = state.pending.length > 0;
  if (pending && stroke === "DEL") {
    return stepBack(state);
  }
  if (repeat && pending) {
    return swallow(state, null);
  }
  const typesText = env.mode === "insert" || env.mode === "raw";
  if (typesText && !pending && !isModifiedStroke(stroke)) {
    return pass(state);
  }
  const canCount = env.mode === "normal" && !pending;
  const startsCount = /^[1-9]$/.test(stroke) || (stroke === "0" && state.count !== "");
  if (canCount && startsCount) {
    const count = String(Math.min(MAX_COUNT, parseInt(`${state.count}${stroke}`, 10)));
    return swallow({ ...state, count }, { kind: "pending" });
  }
  return null;
}

/** The stroke as part of a key sequence: run, wait for more, report, or pass. */
function sequenceStep(env: MachineEnv, state: MachineState, input: StrokeInput): MachineStep {
  const map = state.frozen ?? effectiveFor(env);
  const seq = [...state.pending, input.stroke];
  const { hit, more } = lookup(map, seq);
  if (hit && !more) {
    return runHit({ env, state, command: hit.command, repeat: input.repeat });
  }
  const hasContexts = env.contexts.length > 0;
  const leaderPrefix = env.mode === "normal" && isLocalleaderPrefix(env.keymap, seq);
  if (more || leaderPrefix) {
    const next: MachineState = { ...state, pending: seq, frozen: map };
    if (leaderPrefix && !more && !hasContexts) {
      return swallow(next, { kind: "report", text: "No local keys here" });
    }
    return swallow(next, { kind: "pending" });
  }
  if (!isIdle(state)) {
    return undefinedEnding(env, seq, hasContexts);
  }
  return pass(state);
}

/** The next state for one stroke. */
export function step(env: MachineEnv, state: MachineState, input: StrokeInput): MachineStep {
  return (
    escapeStep(env, state, input.stroke) ??
    preludeStep(env, state, input) ??
    sequenceStep(env, state, input)
  );
}
