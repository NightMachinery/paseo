// YPaseo fork: see YPASEO.md. Reads a keymap file in the evilify skill's shared EDN format (the
// built-in default-keys.ts, and in M2 the user's ~/.config/ypaseo/keys.edn) into its named maps.
// Any problem throws a KeymapError naming the map, the chord and the line, so a caller can keep the
// built-in keys whole and show the user exactly what to fix.
//
// Named maps (effective.ts says which are active together):
// - mode maps: :normal, :dialog (a stock dialog or menu is open), :insert (a text box has focus),
//   :raw (a terminal, a vim-mode editor or a web page owns the keys);
// - region maps, active in Normal mode where the cursor is: :sidebar, :chat, :tree, :changes,
//   :page;
// - context maps, typed after the localleader ("," or "SPC m"): :agent, :permission, ...;
// - :global, active in every mode below all the others, and the one map still active with modal
//   keys off (like Doom's `(map! :g ...)`). Its chords start with C-, M- or s-, as in :insert.
// Extensions beyond the portable subset: a string labels a prefix in which-key, :localleader lists
// the chords that start the context maps, :keyless lists commands left without a key on purpose,
// an uppercase letter is an alias for S- and the letter, and Purple's key names are aliases.

import { ChordSyntaxError, normalizeChord } from "./chord";
import { describeEdnForm, EdnSyntaxError, readEdnForms, type EdnForm } from "./edn";

export const MODE_MAPS = ["normal", "dialog", "insert", "raw"] as const;
export const REGION_MAPS = ["sidebar", "chat", "tree", "changes", "page"] as const;
export const CONTEXT_MAPS = [
  "agent",
  "permission",
  "question",
  "terminal-tab",
  "browser-tab",
  "file-tab",
  "workspace-row",
  "changes-row",
  "tree-row",
  "settings",
] as const;

/** The map active in every mode, below every other map, and with modal keys off. */
export const GLOBAL_MAP = "global";

export type ModeMapName = (typeof MODE_MAPS)[number];
export type RegionMapName = (typeof REGION_MAPS)[number];
export type ContextMapName = (typeof CONTEXT_MAPS)[number];
export type MapName = ModeMapName | RegionMapName | ContextMapName | typeof GLOBAL_MAP;

export const MAP_NAMES: readonly MapName[] = [
  ...MODE_MAPS,
  GLOBAL_MAP,
  ...REGION_MAPS,
  ...CONTEXT_MAPS,
];
export const MAX_KEYFILE_BYTES = 64 * 1024;

export function isMapName(name: string): name is MapName {
  return MAP_NAMES.some((known) => known === name);
}

export function isContextMap(name: MapName): name is ContextMapName {
  return CONTEXT_MAPS.some((known) => known === name);
}

export function isRegionMap(name: MapName): name is RegionMapName {
  return REGION_MAPS.some((known) => known === name);
}

interface KeymapErrorInput {
  reason: string;
  map?: string | null;
  chord?: string | null;
  line?: number | null;
}

/** A keymap file that cannot be used, with where the problem is. */
export class KeymapError extends Error {
  readonly reason: string;
  readonly map: string | null;
  readonly chord: string | null;
  readonly line: number | null;
  constructor(input: KeymapErrorInput) {
    const map = input.map ?? null;
    const chord = input.chord ?? null;
    const line = input.line ?? null;
    super(describeKeymapProblem({ reason: input.reason, map, chord, line }));
    this.name = "KeymapError";
    this.reason = input.reason;
    this.map = map;
    this.chord = chord;
    this.line = line;
  }
}

function describeKeymapProblem(input: Required<KeymapErrorInput>): string {
  const where: string[] = [];
  if (input.map !== null) {
    where.push(`:${input.map}`);
  }
  if (input.chord !== null) {
    where.push(JSON.stringify(input.chord));
  }
  const place = where.length > 0 ? ` (${where.join(" ")})` : "";
  const line = input.line !== null ? `line ${input.line}` : "";
  const head = `${line}${place}`.trim();
  return head ? `${head}: ${input.reason}` : input.reason;
}

export type BindingValue =
  | { kind: "command"; command: string }
  | { kind: "label"; label: string }
  | { kind: "remove" };

export interface KeyFileEntry {
  /** The chord in canonical spelling, strokes joined by single spaces. */
  chord: string;
  /** The chord as written in the file. */
  raw: string;
  line: number;
  value: BindingValue;
}

export interface KeyFileList {
  items: string[];
  line: number;
}

export interface KeyFile {
  maps: Map<MapName, KeyFileEntry[]>;
  localleader: KeyFileList | null;
  keyless: KeyFileList | null;
}

function chordOf(raw: string, input: { map: string; line: number }): string {
  try {
    return normalizeChord(raw).join(" ");
  } catch (error) {
    if (error instanceof ChordSyntaxError) {
      throw new KeymapError({ reason: error.reason, map: input.map, chord: raw, line: input.line });
    }
    throw error;
  }
}

function readValue(form: EdnForm, where: { map: string; chord: string }): BindingValue {
  const at = { ...where, line: form.line };
  if (form.kind === "nil") {
    return { kind: "remove" };
  }
  if (form.kind === "keyword") {
    if (form.name.includes("/")) {
      throw new KeymapError({
        reason: `:${form.name}: write the command without a namespace`,
        ...at,
      });
    }
    return { kind: "command", command: form.name };
  }
  if (form.kind === "string") {
    if (!form.value.trim()) {
      throw new KeymapError({ reason: "an empty label", ...at });
    }
    return { kind: "label", label: form.value };
  }
  throw new KeymapError({
    reason: `${describeEdnForm(form)}: a binding is a command keyword, nil, or a label string`,
    ...at,
  });
}

function readBindings(form: EdnForm, map: MapName): KeyFileEntry[] {
  if (form.kind !== "map") {
    throw new KeymapError({
      reason: "must be a map from chords to commands",
      map,
      line: form.line,
    });
  }
  const entries: KeyFileEntry[] = [];
  const rawSeen = new Set<string>();
  const chordSeen = new Map<string, string>();
  for (const { key, value } of form.entries) {
    if (key.kind !== "string") {
      throw new KeymapError({
        reason: `${describeEdnForm(key)}: a chord must be a string, like "g t"`,
        map,
        line: key.line,
      });
    }
    const raw = key.value;
    if (rawSeen.has(raw)) {
      throw new KeymapError({ reason: "appears twice", map, chord: raw, line: key.line });
    }
    rawSeen.add(raw);
    const chord = chordOf(raw, { map, line: key.line });
    const earlier = chordSeen.get(chord);
    if (earlier !== undefined) {
      throw new KeymapError({
        reason: `the same chord as ${JSON.stringify(earlier)}`,
        map,
        chord: raw,
        line: key.line,
      });
    }
    chordSeen.set(chord, raw);
    entries.push({ chord, raw, line: key.line, value: readValue(value, { map, chord: raw }) });
  }
  return entries;
}

function readLocalleader(form: EdnForm): KeyFileList {
  if (form.kind !== "vector") {
    throw new KeymapError({
      reason: 'must be a vector of chords, like ["," "SPC m"]',
      map: "localleader",
      line: form.line,
    });
  }
  const items = form.items.map((item) => {
    if (item.kind !== "string") {
      throw new KeymapError({
        reason: `${describeEdnForm(item)} is not a chord string`,
        map: "localleader",
        line: item.line,
      });
    }
    return chordOf(item.value, { map: "localleader", line: item.line });
  });
  return { items, line: form.line };
}

function readKeyless(form: EdnForm): KeyFileList {
  const isKeywordVector =
    form.kind === "vector" && form.items.every((item) => item.kind === "keyword");
  if (form.kind !== "vector" || !isKeywordVector) {
    throw new KeymapError({
      reason: "must be a vector of command keywords",
      map: "keyless",
      line: form.line,
    });
  }
  const items: string[] = [];
  for (const item of form.items) {
    if (item.kind === "keyword") {
      items.push(item.name);
    }
  }
  return { items, line: form.line };
}

function readTopLevel(text: string): Extract<EdnForm, { kind: "map" }> {
  let forms: EdnForm[];
  try {
    forms = readEdnForms(text);
  } catch (error) {
    if (error instanceof EdnSyntaxError) {
      throw new KeymapError({ reason: `not valid EDN: ${error.reason}`, line: error.line });
    }
    throw error;
  }
  if (forms.length === 0) {
    throw new KeymapError({ reason: "the file is empty: write {} for no changes" });
  }
  if (forms.length > 1) {
    throw new KeymapError({
      reason: "the file must hold exactly one map, {...}; this is a second form",
      line: forms[1].line,
    });
  }
  const top = forms[0];
  if (top.kind !== "map") {
    throw new KeymapError({
      reason: "the file must hold exactly one map, {...}",
      line: top.line,
    });
  }
  return top;
}

/** Reads a keymap file into its named maps. Throws a KeymapError naming the first problem. */
export function readKeyFile(text: string): KeyFile {
  if (new TextEncoder().encode(text).length > MAX_KEYFILE_BYTES) {
    throw new KeymapError({ reason: `the file is larger than ${MAX_KEYFILE_BYTES / 1024} KiB` });
  }
  const top = readTopLevel(text);
  const file: KeyFile = { maps: new Map(), localleader: null, keyless: null };
  const seen = new Set<string>();
  for (const { key, value } of top.entries) {
    if (key.kind !== "keyword") {
      throw new KeymapError({
        reason: `${describeEdnForm(key)} is not a keyword: name a map like :normal`,
        line: key.line,
      });
    }
    const name = key.name;
    if (seen.has(name)) {
      throw new KeymapError({ reason: "appears twice", map: name, line: key.line });
    }
    seen.add(name);
    if (name === "localleader") {
      file.localleader = readLocalleader(value);
    } else if (name === "keyless") {
      file.keyless = readKeyless(value);
    } else if (isMapName(name)) {
      file.maps.set(name, readBindings(value, name));
    } else {
      const known = [...MAP_NAMES, "localleader", "keyless"].map((m) => `:${m}`).join(" ");
      throw new KeymapError({
        reason: `unknown map (known: ${known})`,
        map: name,
        line: key.line,
      });
    }
  }
  return file;
}
