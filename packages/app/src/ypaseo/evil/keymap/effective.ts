// YPaseo fork: see YPASEO.md. Builds evil's keymap from the built-in keymap file and the user's
// overlay, then answers what a key sequence means right now (the effective map). Dispatch,
// which-key, M-x and every help view read the same effective map.
//
// Overlay works within each named map: a user entry replaces the built-in entry with the same
// chord, nil removes only that exact entry. Context precedence then works across the active maps,
// most specific first: a binding hides a less specific binding with the same chord, or one it
// collides with as a prefix (a "g" command hides "g s s"; "g s x" hides a "g s" command).
// :global is the last map of every stack (focus.web.ts's stackFor), so any other map shadows it.

import { isModifiedStroke } from "./chord";
import {
  isContextMap,
  isRegionMap,
  KeymapError,
  MAP_NAMES,
  MODE_MAPS,
  REGION_MAPS,
  CONTEXT_MAPS,
  GLOBAL_MAP,
  type KeyFile,
  type MapName,
} from "./keyfile";

export interface BoundCommand {
  command: string;
  /** The line in the user's file that bound it, or null for a built-in binding. */
  userLine: number | null;
  /** The built-in command the user's file replaced on this chord, if any. */
  replaced: string | null;
}

/** A built-in binding the user's file removed with nil, for the help views. */
export interface RemovedBinding {
  map: MapName;
  chord: string;
  command: string;
  line: number;
}

export interface NamedMap {
  binds: Map<string, BoundCommand>;
  labels: Map<string, string>;
}

export interface Keymap {
  maps: ReadonlyMap<MapName, NamedMap>;
  localleader: readonly string[];
  keyless: ReadonlySet<string>;
  removed: readonly RemovedBinding[];
}

/** One chord of the effective map. Context bindings appear once under each localleader. */
export interface Binding {
  keys: string;
  seq: readonly string[];
  command: string;
  map: MapName;
}

export interface EffectiveMap {
  stack: readonly MapName[];
  binds: readonly Binding[];
  labels: ReadonlyMap<string, string>;
}

/** Commands the keymap must keep a key for, and the maps (any one of them) that may hold it.
 * :global counts for Normal mode, since it is active there too. */
const REQUIRED_BINDINGS: readonly { maps: readonly MapName[]; command: string }[] = [
  { maps: ["normal", GLOBAL_MAP], command: "m-x" },
  { maps: ["raw"], command: "escape" },
];

/** Maps that are active while a text box or terminal types plain keys. */
function typesPlainKeys(name: MapName): boolean {
  return name === "insert" || name === "raw" || name === GLOBAL_MAP;
}

function splitChord(chord: string): string[] {
  return chord.split(" ");
}

/** Whether seq is longer than prefix and starts with it. */
export function startsWith(seq: readonly string[], prefix: readonly string[]): boolean {
  return prefix.length < seq.length && prefix.every((stroke, i) => seq[i] === stroke);
}

function emptyMaps(): Map<MapName, NamedMap> {
  const maps = new Map<MapName, NamedMap>();
  for (const name of MAP_NAMES) {
    maps.set(name, { binds: new Map(), labels: new Map() });
  }
  return maps;
}

function mapOf(maps: ReadonlyMap<MapName, NamedMap>, name: MapName): NamedMap {
  const map = maps.get(name);
  if (!map) {
    throw new Error(`evil keymap has no map :${name}`);
  }
  return map;
}

function checkReserved(input: { map: MapName; chord: string; binds: boolean; line: number }) {
  const seq = splitChord(input.chord);
  const first = seq[0];
  const at = { map: input.map, chord: input.chord, line: input.line };
  if (seq.some((stroke) => /(^|-)s-/.test(stroke))) {
    throw new KeymapError({ reason: "Command (s-) keys belong to Paseo's own shortcuts", ...at });
  }
  if (first === "ESC" || first === "C-g") {
    throw new KeymapError({ reason: `${first} always backs out; it cannot be rebound`, ...at });
  }
  if ((input.map === "insert" || input.map === GLOBAL_MAP) && first === "C-[") {
    throw new KeymapError({ reason: "C-[ always leaves the text box", ...at });
  }
  const countsHere = !isContextMap(input.map) && !typesPlainKeys(input.map);
  if (input.binds && countsHere && /^[1-9]$/.test(first)) {
    throw new KeymapError({ reason: "digits start a count", ...at });
  }
}

interface LayerInput {
  maps: Map<MapName, NamedMap>;
  file: KeyFile;
  commands: ReadonlySet<string>;
  isUser: boolean;
}

interface LayerExtras {
  localleader: string[];
  keyless: Set<string>;
  removed: RemovedBinding[];
}

/** The built-in command a user entry replaces or removes on its chord, if any. */
function changedByUser(isUser: boolean, before: BoundCommand | undefined): string | null {
  return isUser && before ? before.command : null;
}

function layer(input: LayerInput, keymap: LayerExtras) {
  const { file, commands, isUser } = input;
  if (file.localleader) {
    keymap.localleader = [...file.localleader.items];
  }
  for (const command of file.keyless?.items ?? []) {
    if (!commands.has(command)) {
      throw new KeymapError({
        reason: `no command :${command}`,
        map: "keyless",
        line: isUser ? (file.keyless?.line ?? null) : null,
      });
    }
    keymap.keyless.add(command);
  }
  for (const [name, entries] of file.maps) {
    const map = mapOf(input.maps, name);
    for (const entry of entries) {
      const at = { map: name, chord: entry.raw, line: isUser ? entry.line : null };
      if (isUser) {
        checkReserved({
          map: name,
          chord: entry.chord,
          binds: entry.value.kind === "command",
          line: entry.line,
        });
      }
      const changed = changedByUser(isUser, map.binds.get(entry.chord));
      if (entry.value.kind === "remove") {
        if (changed !== null) {
          keymap.removed.push({
            map: name,
            chord: entry.chord,
            command: changed,
            line: entry.line,
          });
        }
        map.binds.delete(entry.chord);
        map.labels.delete(entry.chord);
      } else if (entry.value.kind === "command") {
        if (!commands.has(entry.value.command)) {
          throw new KeymapError({
            reason: `no command :${entry.value.command}; SPC h f lists the commands`,
            ...at,
          });
        }
        map.labels.delete(entry.chord);
        map.binds.set(entry.chord, {
          command: entry.value.command,
          userLine: isUser ? entry.line : null,
          replaced: changed,
        });
      } else {
        map.labels.set(entry.chord, entry.value.label);
      }
    }
  }
}

function hasChildren(map: NamedMap, prefix: readonly string[]): boolean {
  return [...map.binds.keys()].some((chord) => startsWith(splitChord(chord), prefix));
}

function checkMap(maps: ReadonlyMap<MapName, NamedMap>, name: MapName) {
  const map = mapOf(maps, name);
  const chords = [...map.binds.entries()];
  for (const [a, boundA] of chords) {
    for (const [b, boundB] of chords) {
      if (!startsWith(splitChord(b), splitChord(a))) {
        continue;
      }
      throw new KeymapError({
        reason: `runs a command and also starts ${JSON.stringify(b)}`,
        map: name,
        chord: a,
        line: boundA.userLine ?? boundB.userLine,
      });
    }
  }
  for (const [chord, label] of map.labels) {
    if (map.binds.has(chord)) {
      throw new KeymapError({
        reason: `a label (${JSON.stringify(label)}) on a chord that runs a command`,
        map: name,
        chord,
      });
    }
    const lower = isRegionMap(name) ? [map, mapOf(maps, "normal")] : [map];
    if (!lower.some((candidate) => hasChildren(candidate, splitChord(chord)))) {
      throw new KeymapError({
        reason: `a label (${JSON.stringify(label)}) on a chord that starts nothing`,
        map: name,
        chord,
      });
    }
  }
  if (typesPlainKeys(name)) {
    for (const [chord, bound] of map.binds) {
      if (!isModifiedStroke(splitChord(chord)[0])) {
        const where =
          name === GLOBAL_MAP ? "in :global (active while typing)" : "in a text box or terminal";
        throw new KeymapError({
          reason: `${where} a chord must start with C- or M-, or it would type`,
          map: name,
          chord,
          line: bound.userLine,
        });
      }
    }
  }
}

function checkLocalleader(maps: ReadonlyMap<MapName, NamedMap>, localleader: readonly string[]) {
  const normal = mapOf(maps, "normal");
  for (const chord of localleader) {
    const seq = splitChord(chord);
    for (const [bound, { userLine }] of normal.binds) {
      const boundSeq = splitChord(bound);
      const collides = bound === chord || startsWith(seq, boundSeq) || startsWith(boundSeq, seq);
      if (collides) {
        throw new KeymapError({
          reason: `the localleader ${JSON.stringify(chord)} is also a command chord`,
          map: "normal",
          chord: bound,
          line: userLine,
        });
      }
    }
  }
}

function checkRequired(maps: ReadonlyMap<MapName, NamedMap>, hasUser: boolean) {
  for (const required of REQUIRED_BINDINGS) {
    const bound = required.maps.some((name) =>
      [...mapOf(maps, name).binds.values()].some((b) => b.command === required.command),
    );
    if (bound) {
      continue;
    }
    const where = required.maps.map((name) => `:${name}`).join(" or ");
    const reason = hasUser
      ? `the last key for :${required.command} in ${where} was removed; it needs one`
      : `no key for :${required.command} in ${where}`;
    throw new KeymapError({ reason, map: required.maps[0] });
  }
}

/**
 * The keymap from the built-in file and the user's (null: none), checked against the known
 * command ids. Throws a KeymapError when either is wrong; the caller then builds it without the
 * user's file.
 */
export function buildKeymap(input: {
  base: KeyFile;
  user: KeyFile | null;
  commands: ReadonlySet<string>;
}): Keymap {
  const maps = emptyMaps();
  const extras: LayerExtras = { localleader: [], keyless: new Set(), removed: [] };
  layer({ maps, file: input.base, commands: input.commands, isUser: false }, extras);
  if (input.user) {
    layer({ maps, file: input.user, commands: input.commands, isUser: true }, extras);
  }
  for (const name of MAP_NAMES) {
    checkMap(maps, name);
  }
  checkLocalleader(maps, extras.localleader);
  checkRequired(maps, input.user !== null);
  return {
    maps,
    localleader: extras.localleader,
    keyless: extras.keyless,
    removed: extras.removed,
  };
}

/** Every binding in the keymap; context maps appear under each localleader. */
export function allBindings(keymap: Keymap): Binding[] {
  const out: Binding[] = [];
  for (const [map, named] of keymap.maps) {
    for (const [chord, { command }] of named.binds) {
      if (!isContextMap(map)) {
        out.push({ keys: chord, seq: splitChord(chord), command, map });
        continue;
      }
      for (const leader of keymap.localleader) {
        const keys = `${leader} ${chord}`;
        out.push({ keys, seq: splitChord(keys), command, map });
      }
    }
  }
  return out;
}

function hides(higher: Binding, lower: Binding): boolean {
  return (
    higher.keys === lower.keys ||
    startsWith(lower.seq, higher.seq) ||
    startsWith(higher.seq, lower.seq)
  );
}

function effectiveLabels(keymap: Keymap, stack: readonly MapName[]): Map<string, string> {
  const labels = new Map<string, string>();
  function add(chord: string, label: string) {
    if (!labels.has(chord)) {
      labels.set(chord, label);
    }
  }
  for (const name of stack) {
    const named = mapOf(keymap.maps, name);
    if (!isContextMap(name)) {
      for (const [chord, label] of named.labels) add(chord, label);
      continue;
    }
    for (const leader of keymap.localleader) {
      add(leader, name);
      for (const [chord, label] of named.labels) add(`${leader} ${chord}`, label);
    }
  }
  return labels;
}

/** The effective map for an ordered stack of active maps, most specific first. */
export function effective(keymap: Keymap, stack: readonly MapName[]): EffectiveMap {
  const all = allBindings(keymap);
  const binds: Binding[] = [];
  for (const name of stack) {
    for (const binding of all) {
      if (binding.map !== name) {
        continue;
      }
      const hidden = binds.some((higher) => higher.map !== name && hides(higher, binding));
      if (!hidden) {
        binds.push(binding);
      }
    }
  }
  return { stack, binds, labels: effectiveLabels(keymap, stack) };
}

export interface Lookup {
  /** The binding for exactly this sequence, if any. */
  hit: Binding | null;
  /** Whether the sequence starts longer bindings. */
  more: boolean;
}

export function lookup(map: EffectiveMap, seq: readonly string[]): Lookup {
  const keys = seq.join(" ");
  return {
    hit: map.binds.find((binding) => binding.keys === keys) ?? null,
    more: map.binds.some((binding) => startsWith(binding.seq, seq)),
  };
}

const PRIMARY_ORDER: readonly MapName[] = [
  "normal",
  ...REGION_MAPS,
  ...CONTEXT_MAPS,
  ...MODE_MAPS.filter((name) => name !== "normal"),
  GLOBAL_MAP,
];

function contextRank(map: MapName): number {
  return isContextMap(map) ? 1 : 0;
}

/**
 * The key to show for a command: a key outside the context maps if it has one, then its shortest
 * chord, ties to the earlier map, then file order.
 */
export function primaryKey(keymap: Keymap, command: string): string {
  const candidates = allBindings(keymap).filter((binding) => binding.command === command);
  // A context map's key works only after the localleader in one kind of tab, so any other key
  // comes first, however short the context key looks.
  candidates.sort(
    (a, b) =>
      contextRank(a.map) - contextRank(b.map) ||
      a.seq.length - b.seq.length ||
      PRIMARY_ORDER.indexOf(a.map) - PRIMARY_ORDER.indexOf(b.map),
  );
  return candidates[0]?.keys ?? "";
}

export type Continuation =
  | { kind: "group"; key: string; label: string }
  /** global: the chord is a `:global` one, which which-key tags. Absent otherwise. */
  | { kind: "command"; key: string; label: string; command: string; global?: true };

export interface CommandLookup {
  label(command: string): string;
  applies(command: string): boolean;
}

// Letters before punctuation, lower case before upper, as which-key orders them.
function continuationOrder(key: string): string {
  if (/^[a-z]$/.test(key)) return `0${key}`;
  if (/^[A-Z]$/.test(key)) return `1${key.toLowerCase()}${key}`;
  return `2${key}`;
}

/** What may follow prefix, for which-key, leaving out commands that do not apply here. */
export function continuations(
  map: EffectiveMap,
  prefix: readonly string[],
  commands: CommandLookup,
): Continuation[] {
  const out = new Map<string, Continuation>();
  for (const binding of map.binds) {
    if (!startsWith(binding.seq, prefix) || !commands.applies(binding.command)) {
      continue;
    }
    const key = binding.seq[prefix.length];
    const isLeaf = binding.seq.length === prefix.length + 1;
    const existing = out.get(key);
    if (isLeaf && (!existing || existing.kind === "group")) {
      out.set(key, {
        key,
        label: commands.label(binding.command),
        kind: "command",
        command: binding.command,
        ...(binding.map === GLOBAL_MAP ? { global: true as const } : {}),
      });
    } else if (!isLeaf && !existing) {
      const label = map.labels.get([...prefix, key].join(" ")) ?? "prefix";
      out.set(key, { key, label, kind: "group" });
    }
  }
  return [...out.values()].sort((a, b) =>
    continuationOrder(a.key).localeCompare(continuationOrder(b.key)),
  );
}
