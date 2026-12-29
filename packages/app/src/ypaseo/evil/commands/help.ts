// YPaseo fork: see YPASEO.md. What evil's four help views show, worked out from the effective
// keymap and nothing else, so a key the user's file remaps shows its new binding everywhere:
// - the `?` cheatsheet's curated cards, which name command ids and look their keys up;
// - the `SPC h b` binding list, grouped by map (the maps consulted here first) and by prefix;
// - `SPC h k`, which reads one key sequence without running it and names what it would run;
// - `SPC h f`, every key of one command and where each works.
// Pure: the views (ui/help-*.web.tsx) pass in the keymap and the stack of active maps.

import { foldDigitRuns } from "../keymap/digit-runs";
import {
  allBindings,
  effective,
  lookup,
  primaryKey,
  startsWith,
  type Binding,
  type Keymap,
} from "../keymap/effective";
import { GLOBAL_MAP, isContextMap, MAP_NAMES, type MapName } from "../keymap/keyfile";

/** Where the user's keymap file lives (the keymap-file worker reads it from there). */
export const EVIL_KEYMAP_FILE_PATH = "~/.config/ypaseo/keys.edn";

export const HELP_TEXT = {
  cheatsheetTitle: "Keyboard cheatsheet",
  cheatsheetSubtitle: "The keys worth learning first, as bound now",
  bindingsTitle: "Every key",
  bindingsFilter: "Filter by key, name or id",
  describeKeyTitle: "Describe key",
  describeKeyPrompt: "Press a key sequence to describe it; ESC cancels",
  readingPrefix: "Describe key:",
  readingHint: "ESC cancels",
  describeCommandTitle: "Describe command",
  describeCommandPrompt: "Describe command",
  available: "Available here",
  unavailable: "Not available here",
  noKeyOnPurpose: "No key, on purpose: run it with M-x",
  noKey: "No key: run it with M-x",
  keylessDefault: "Reached by name or by another command",
  removedByFile: "removed by your file",
  yourFile: "your file",
} as const;

/** Why a command is listed under :keyless, for SPC h f. Unlisted ones get a general reason. */
const KEYLESS_REASONS: Readonly<Record<string, string>> = {
  "undo-rewind":
    "Use the inline button immediately after a rewind, or run this command by name later.",
  "voice-mute-toggle":
    "Stock mutes the voice session with Space, which evil keeps for the leader; M-x runs it",
  "stock-command-center":
    "SPC SPC (find) lists the same places and commands in evil's own palette; M-x runs it",
};

export function keylessReason(command: string): string {
  return KEYLESS_REASONS[command] ?? HELP_TEXT.keylessDefault;
}

/** Where a binding in each map works, completing "works …". */
const MAP_PLACES: Readonly<Record<MapName, string>> = {
  normal: "everywhere in Normal mode",
  dialog: "in a dialog or menu",
  insert: "in a text box",
  raw: "in a terminal or vim-mode editor",
  global: "in every mode, a text box and a terminal too, and with modal keys off",
  sidebar: "in the sidebar",
  chat: "in an agent's chat",
  tree: "in the file tree",
  changes: "in the changed files",
  page: "on a page or panel",
  agent: "after the localleader, with an agent tab focused",
  permission: "after the localleader, with a permission request shown",
  question: "after the localleader, with a question shown",
  "terminal-tab": "after the localleader, with a terminal tab focused",
  "browser-tab": "after the localleader, with a browser tab focused",
  "file-tab": "after the localleader, with a file tab focused",
  "workspace-row": "after the localleader, on a sidebar row",
  "changes-row": "after the localleader, on a changed file",
  "tree-row": "after the localleader, on a file tree row",
  settings: "after the localleader, in Settings",
};

/** The binding list's heading for each map. */
const MAP_TITLES: Readonly<Record<MapName, string>> = {
  normal: "Normal mode",
  dialog: "In a dialog or menu",
  insert: "In a text box",
  raw: "In a terminal or editor",
  global: "Global · every mode, and with modal keys off",
  sidebar: "In the sidebar",
  chat: "In an agent's chat",
  tree: "In the file tree",
  changes: "In the changed files",
  page: "On a page or panel",
  agent: "Localleader · agent",
  permission: "Localleader · permission",
  question: "Localleader · question",
  "terminal-tab": "Localleader · terminal",
  "browser-tab": "Localleader · browser",
  "file-tab": "Localleader · file",
  "workspace-row": "Localleader · workspace row",
  "changes-row": "Localleader · changed file",
  "tree-row": "Localleader · file tree row",
  settings: "Localleader · settings",
};

export function mapPlace(map: MapName): string {
  return MAP_PLACES[map];
}

export function mapTitle(map: MapName): string {
  return MAP_TITLES[map];
}

/** What the help views need to know about commands, from the registry. */
export interface HelpCommands {
  label(command: string): string;
}

/** The maps consulted where the keys are now, most specific first: contexts, then the stack. */
export interface HelpPlace {
  contexts: readonly MapName[];
  stack: readonly MapName[];
}

// --- the cheatsheet -------------------------------------------------------------------------

/** A cheatsheet row: the commands whose keys it shows (in order), and what they do. */
export type CheatsheetEntry =
  | { kind: "commands"; commands: readonly string[]; text: string }
  | { kind: "leader"; text: string }
  | { kind: "localleader"; text: string };

export interface CheatsheetCard {
  title: string;
  entries: readonly CheatsheetEntry[];
}

function row(commands: readonly string[], text: string): CheatsheetEntry {
  return { kind: "commands", commands, text };
}

/** The cards of `?`, grouped as the default keymap is. Keys are looked up when shown. */
export const CHEATSHEET_CARDS: readonly CheatsheetCard[] = [
  {
    title: "Modes",
    entries: [
      row(["insert"], "Into the text box (Insert)"),
      row(["escape"], "Back out one step"),
      { kind: "leader", text: "Leader: every command by group" },
      { kind: "localleader", text: "Keys for what is focused" },
      row(["m-x"], "Run any command by name"),
      row(["modal-keys-toggle"], "Modal keys on or off"),
    ],
  },
  {
    title: "Moving",
    entries: [
      row(["scroll-down", "scroll-up"], "Scroll down / up"),
      row(["half-down", "half-up"], "Half a page down / up"),
      row(
        ["scroll-top", "scroll-bottom"],
        "Top (in a chat, first prompt) / bottom; 3gg: third, 3G: third-latest",
      ),
      row(["prompt-next", "prompt-prev"], "Next / previous prompt"),
      row(["region-sidebar", "region-main", "region-explorer"], "Sidebar / pane / explorer"),
      row(["home"], "Home"),
      row(["settings"], "Settings"),
    ],
  },
  {
    title: "Tabs and workspaces",
    entries: [
      row(["tab-next", "tab-prev"], "Next / previous tab (3gt: the third)"),
      row(["tab-close"], "Close the tab"),
      row(["agent-new"], "New agent"),
      row(["workspace-next", "workspace-prev"], "Next / previous workspace"),
      row(["recent-older", "recent-newer"], "Older / newer recent place (hold: a list)"),
      row(["workspace-1"], "Workspace 1 (to 9) in the sidebar"),
      row(["workspace-switch"], "Switch workspace"),
      row(["tab-switch"], "Switch to a tab by name"),
      row(["find"], "Find a place or command"),
      row(["files-search"], "Find a file"),
    ],
  },
  {
    title: "Panes",
    entries: [
      row(["pane-left", "pane-down", "pane-up", "pane-right"], "Pane left / down / up / right"),
      row(["pane-split-right", "pane-split-down"], "Split right / down"),
      row(["pane-close"], "Close the pane"),
      row(["tab-move-left"], "Move the tab to the left pane"),
      row(["focus-mode-toggle"], "Focus mode"),
      row(["sidebar-toggle", "explorer-toggle"], "Sidebar / explorer"),
    ],
  },
  {
    title: "Composer",
    entries: [
      row(["send"], "Send the message"),
      row(["agent-stop"], "Stop the agent"),
      row(["mode-cycle"], "Next agent mode"),
      row(["model-picker"], "Pick a model"),
      row(["effort-cycle"], "Next effort"),
      row(["dictation-toggle"], "Dictation"),
      row(["kill-word-backward"], "Delete the word before the caret"),
      row(["insert-agent-id"], "Insert an agent's id"),
      row(["insert-agent-id-from-desk"], "Insert the id of a desk node's agent"),
    ],
  },
  {
    title: "Listening",
    entries: [
      row(["speech-toggle"], "Play or stop the line (or word), slowly"),
      row(["speech-natural"], "The same at natural speed"),
      row(["speech-repeat"], "Hear the last thing again"),
      row(["speech-line-prev", "speech-line-next"], "Previous / next line"),
      row(["speech-word-prev", "speech-word-next"], "Previous / next word"),
      row(["speech-reveal"], "Next part, translation or hide"),
      row(["speech-show-text"], "Show the whole text"),
      row(["speech-ask"], "Mark the word to ask about it"),
      row(["speech-grammar"], "Ask for the sentence's grammar"),
      row(["speech-hints"], "Play something by its hint"),
    ],
  },
  {
    title: "Help",
    entries: [
      row(["cheatsheet"], "This cheatsheet"),
      row(["bindings"], "Every key, with a filter"),
      row(["describe-key"], "What does a key do?"),
      row(["describe-command"], "Keys and needs of a command"),
      row(["stock-shortcuts"], "Paseo's own shortcuts"),
    ],
  },
];

/** A cheatsheet row with its keys: one chord per command, or the leader keys. */
export interface CheatsheetRow {
  keys: readonly string[];
  text: string;
}

export interface CheatsheetCardNow {
  title: string;
  rows: readonly CheatsheetRow[];
}

function entryKeys(keymap: Keymap, entry: CheatsheetEntry): string[] | null {
  if (entry.kind === "leader") {
    return ["SPC"];
  }
  if (entry.kind === "localleader") {
    return keymap.localleader.length > 0 ? [...keymap.localleader] : null;
  }
  const keys = entry.commands.map((command) => primaryKey(keymap, command));
  return keys.every(Boolean) ? keys : null;
}

/** The title of the cheatsheet's last card, the `:global` chords. */
export const GLOBAL_CARD_TITLE = "Global: every mode, and with modal keys off";

/** The cheatsheet card listing every `:global` chord with its command, or null when it has none. */
export function globalCard(keymap: Keymap, commands: HelpCommands): CheatsheetCardNow | null {
  const binds = [...(keymap.maps.get(GLOBAL_MAP)?.binds ?? [])];
  if (binds.length === 0) {
    return null;
  }
  return {
    title: GLOBAL_CARD_TITLE,
    rows: binds.map(([chord, bound]) => ({ keys: [chord], text: commands.label(bound.command) })),
  };
}

/** The cards with the keys in use. A row with a command that has no key drops out of its card. */
export function cheatsheetNow(
  keymap: Keymap,
  cards: readonly CheatsheetCard[] = CHEATSHEET_CARDS,
): CheatsheetCardNow[] {
  const out: CheatsheetCardNow[] = [];
  for (const card of cards) {
    const rows: CheatsheetRow[] = [];
    for (const entry of card.entries) {
      const keys = entryKeys(keymap, entry);
      if (keys) {
        rows.push({ keys, text: entry.text });
      }
    }
    if (rows.length > 0) {
      out.push({ title: card.title, rows });
    }
  }
  return out;
}

// --- the binding list -----------------------------------------------------------------------

/** Where a binding came from, for the binding list's marks. */
export type BindingSource =
  | { kind: "built-in" }
  | { kind: "user"; line: number; replaced: string | null };

export interface BindingRow {
  /** The command id, or the folded id ("workspace-N") of a run of numbered commands. */
  command: string;
  label: string;
  /** Every chord in this map for the command, home first, joined with " / " when shown. */
  keys: readonly string[];
  source: BindingSource;
}

export interface RemovedRow {
  chord: string;
  command: string;
  label: string;
  line: number;
}

export interface BindingGroup {
  /** "SPC b · tab", "g · go", "Other keys". */
  title: string;
  rows: readonly BindingRow[];
}

export interface BindingSection {
  map: MapName;
  title: string;
  /** Whether the engine consults this map where the keys are now. */
  activeHere: boolean;
  groups: readonly BindingGroup[];
  removed: readonly RemovedRow[];
}

const OTHER_KEYS = "Other keys";

/** The prefix group of a chord: "SPC b" for leader chords, else its first stroke, or none. */
function prefixOf(seq: readonly string[]): string | null {
  if (seq[0] === "SPC" && seq.length >= 3) {
    return `SPC ${seq[1]}`;
  }
  return seq.length >= 2 ? seq[0] : null;
}

/** The home chord of a command in one map: its first leader chord, else its first chord. */
function homeChord(chords: readonly string[]): string {
  return chords.find((chord) => chord.startsWith("SPC ")) ?? chords[0];
}

function groupTitle(prefix: string | null, labels: ReadonlyMap<string, string>): string {
  if (prefix === null) {
    return OTHER_KEYS;
  }
  const label = labels.get(prefix);
  return label ? `${prefix} · ${label}` : prefix;
}

// Leader groups first (SPC alone, then SPC a to SPC z), then other prefixes, then single keys.
function groupOrder(prefix: string | null): string {
  if (prefix === null) return "3";
  if (prefix === "SPC") return "0";
  if (prefix.startsWith("SPC ")) {
    const key = prefix.slice(4);
    return `1${key.toLowerCase()}${key}`;
  }
  return `2${prefix}`;
}

function shownChord(keymap: Keymap, map: MapName, chord: string): string {
  const leader = keymap.localleader[0];
  return isContextMap(map) && leader ? `${leader} ${chord}` : chord;
}

function sourceOf(bound: { userLine: number | null; replaced: string | null }): BindingSource {
  if (bound.userLine === null) {
    return { kind: "built-in" };
  }
  return { kind: "user", line: bound.userLine, replaced: bound.replaced };
}

function sectionGroups(keymap: Keymap, map: MapName, commands: HelpCommands): BindingGroup[] {
  const named = keymap.maps.get(map);
  if (!named) {
    return [];
  }
  const chordsByCommand = new Map<string, string[]>();
  for (const [chord, bound] of named.binds) {
    chordsByCommand.set(bound.command, [...(chordsByCommand.get(bound.command) ?? []), chord]);
  }
  // Region maps' prefixes are labelled in :normal, as the keymap checks them.
  const normalLabels = keymap.maps.get("normal")?.labels ?? new Map<string, string>();
  const labels = map === "normal" || isContextMap(map) ? named.labels : normalLabels;
  const groups = new Map<string | null, BindingRow[]>();
  for (const [command, chords] of chordsByCommand) {
    const home = homeChord(chords);
    const prefix = prefixOf(home.split(" "));
    const sorted = [home, ...chords.filter((chord) => chord !== home)];
    const bound = named.binds.get(home);
    const userBound = chords
      .map((chord) => named.binds.get(chord))
      .find((candidate) => candidate !== undefined && candidate.userLine !== null);
    const source = sourceOf(userBound ?? bound ?? { userLine: null, replaced: null });
    const rowOut: BindingRow = {
      command,
      label: commands.label(command),
      keys: sorted.map((chord) => shownChord(keymap, map, chord)),
      source,
    };
    groups.set(prefix, [...(groups.get(prefix) ?? []), rowOut]);
  }
  const prefixes = [...groups.keys()].sort((a, b) => groupOrder(a).localeCompare(groupOrder(b)));
  return prefixes.map((prefix) => ({
    title: groupTitle(prefix, labels),
    rows: foldBindingRows(groups.get(prefix) ?? []),
  }));
}

interface FoldableBindingRow {
  key: string;
  label: string;
  command: string | null;
  row: BindingRow;
}

function unfold(entry: FoldableBindingRow): BindingRow {
  if (entry.key === entry.row.keys[0]) {
    return entry.row;
  }
  const command = entry.command ?? entry.row.command;
  return { ...entry.row, command, label: entry.label, keys: [entry.key] };
}

/** A run of numbered commands (SPC 1 to SPC 9) as one row. */
function foldBindingRows(rows: readonly BindingRow[]): BindingRow[] {
  const entries = rows.map((r) => ({ key: r.keys[0], label: r.label, command: r.command, row: r }));
  return foldDigitRuns(entries).map(unfold);
}

/** The maps in the order the binding list shows them: consulted here first, then the rest. */
export function sectionOrder(place: HelpPlace): MapName[] {
  const here = [...place.contexts, ...place.stack];
  return [...here, ...MAP_NAMES.filter((name) => !here.includes(name))];
}

/** Every binding of the keymap, by map and prefix, with what the user's file changed. */
export function bindingSections(input: {
  keymap: Keymap;
  place: HelpPlace;
  commands: HelpCommands;
}): BindingSection[] {
  const { keymap, place, commands } = input;
  const here = new Set([...place.contexts, ...place.stack]);
  const sections: BindingSection[] = [];
  for (const map of sectionOrder(place)) {
    const groups = sectionGroups(keymap, map, commands);
    const removed = keymap.removed
      .filter((entry) => entry.map === map)
      .map((entry) => ({
        chord: shownChord(keymap, map, entry.chord),
        command: entry.command,
        label: commands.label(entry.command),
        line: entry.line,
      }));
    if (groups.length === 0 && removed.length === 0) {
      continue;
    }
    sections.push({ map, title: mapTitle(map), activeHere: here.has(map), groups, removed });
  }
  return sections;
}

function rowMatches(terms: readonly string[], haystack: string): boolean {
  const text = haystack.toLowerCase();
  return terms.every((term) => text.includes(term));
}

/** The sections narrowed to rows whose keys, label or id contain every typed word. */
export function filterSections(
  sections: readonly BindingSection[],
  filter: string,
): BindingSection[] {
  const terms = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) {
    return [...sections];
  }
  const out: BindingSection[] = [];
  for (const section of sections) {
    const groups = section.groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter((r) =>
          rowMatches(terms, `${r.keys.join(" ")} ${r.label} ${r.command}`),
        ),
      }))
      .filter((group) => group.rows.length > 0);
    const removed = section.removed.filter((r) =>
      rowMatches(terms, `${r.chord} ${r.label} ${r.command}`),
    );
    if (groups.length > 0 || removed.length > 0) {
      out.push({ ...section, groups, removed });
    }
  }
  return out;
}

// --- describe key and describe command ------------------------------------------------------

/** What a typed sequence means in a place, read without running anything. */
export type DescribeKeyStep =
  | { kind: "more" }
  | { kind: "bound"; binding: Binding }
  | { kind: "unbound"; reason: string };

function isLocalleaderStart(keymap: Keymap, seq: readonly string[]): boolean {
  return keymap.localleader.some((leader) => {
    const leaderSeq = leader.split(" ");
    return seq.length <= leaderSeq.length && seq.every((stroke, i) => leaderSeq[i] === stroke);
  });
}

function isWholeLocalleader(keymap: Keymap, seq: readonly string[]): boolean {
  return keymap.localleader.includes(seq.join(" "));
}

/** The meaning of seq where the keys are now, as the engine would read it. */
export function describeKeyStep(input: {
  keymap: Keymap;
  place: HelpPlace;
  /** Normal mode reaches the context maps through the localleader; other modes do not. */
  normal: boolean;
  seq: readonly string[];
}): DescribeKeyStep {
  const { keymap, place, normal, seq } = input;
  const contexts = normal ? place.contexts : [];
  const map = effective(keymap, [...contexts, ...place.stack]);
  const { hit, more } = lookup(map, seq);
  if (hit && !more) {
    return { kind: "bound", binding: hit };
  }
  const leaderStart = normal && isLocalleaderStart(keymap, seq);
  if (more || (leaderStart && !isWholeLocalleader(keymap, seq))) {
    return { kind: "more" };
  }
  const keys = seq.join(" ");
  if (leaderStart || keymap.localleader.some((leader) => startsWith(seq, leader.split(" ")))) {
    if (contexts.length === 0) {
      return { kind: "unbound", reason: `${keys}: no local keys here` };
    }
  }
  if (seq.length === 1 && /^[1-9]$/.test(seq[0]) && normal) {
    return { kind: "unbound", reason: `${keys} starts a count` };
  }
  return { kind: "unbound", reason: `${keys} is undefined here` };
}

/** One key of a command and where it works. */
export interface CommandKey {
  keys: string;
  map: MapName;
  place: string;
}

/** Every key of command, shortest first, with where each works. */
export function commandKeys(keymap: Keymap, command: string): CommandKey[] {
  const bindings = allBindings(keymap).filter((binding) => binding.command === command);
  bindings.sort((a, b) => a.seq.length - b.seq.length);
  return bindings.map((binding) => ({
    keys: binding.keys,
    map: binding.map,
    place: mapPlace(binding.map),
  }));
}

/** Where else a chord is bound than in the map that answered it here. */
export function chordElsewhere(keymap: Keymap, keys: string, except: MapName | null): Binding[] {
  return allBindings(keymap).filter((binding) => binding.keys === keys && binding.map !== except);
}
