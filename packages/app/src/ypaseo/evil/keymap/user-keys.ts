// YPaseo fork: see YPASEO.md. Loads the user's keymap file over the built-in keymap. The file
// comes from a source (user-file.ts and user-file.web.ts: the desktop app's ~/.config/ypaseo/keys.edn,
// or nothing in a plain browser). Each read is applied atomically: a file with any problem changes
// nothing, the last good keymap stays in force, and the banner lists the problems with their
// lines. The next clean read clears them.

import { create } from "zustand";
import type { Keymap } from "./effective";
import { KeymapError, readKeyFile, type KeyFile } from "./keyfile";

export interface UserKeymapFile {
  path: string;
  text: string;
}

/** Where the user's keymap file comes from. */
export interface UserKeymapSource {
  /** False where there is no file (a plain browser, native): only the built-in keys apply. */
  readonly available: boolean;
  /** The file, created from the starter when missing; null where there is none. */
  read(): Promise<UserKeymapFile | null>;
  /** Calls back when the file changes on disk; returns the unsubscribe function. */
  onChange(callback: () => void): () => void;
  /** Opens the file in the system's editor. */
  open(): Promise<void>;
}

// Fork-only text, in English only (YPASEO.md: no locale files).
export const USER_KEYS_TEXT = {
  reloaded: "keys.edn reloaded",
  builtIn: "No keymap file here: the built-in keys are in use",
  readFailed: "Could not read the keymap file",
  openFailed: "Could not open the keymap file",
  outdatedDesktop: "This desktop app cannot read keys.edn. Update YPaseo.",
  desktopOnly: "the desktop app",
} as const;

/** One thing wrong with the user's file, for one banner line. */
export interface UserKeysProblem {
  line: number | null;
  map: string | null;
  chord: string | null;
  reason: string;
}

export interface UserKeysState {
  /** The file's path once read; null before the first read and where there is no file. */
  path: string | null;
  problems: readonly UserKeysProblem[];
  /** The user hid the banner; the next read that still finds problems shows it again. */
  hidden: boolean;
  /** Bumped whenever a new keymap is put in force, so views that show keys recompute. */
  keymapVersion: number;
}

export const INITIAL_USER_KEYS_STATE: UserKeysState = {
  path: null,
  problems: [],
  hidden: false,
  keymapVersion: 0,
};

export const useUserKeysStore = create<UserKeysState>()(() => INITIAL_USER_KEYS_STATE);

export function isUserKeysBannerShown(state: UserKeysState): boolean {
  return state.problems.length > 0 && !state.hidden;
}

/** Hides the banner until the file changes and is still wrong. False when nothing is shown. */
export function hideUserKeysBanner(): boolean {
  const state = useUserKeysStore.getState();
  if (!isUserKeysBannerShown(state)) {
    return false;
  }
  useUserKeysStore.setState({ hidden: true });
  return true;
}

/** `line 3 (:normal "g s"): no command :foo`. */
export function describeUserKeysProblem(problem: UserKeysProblem): string {
  const where: string[] = [];
  if (problem.map !== null) where.push(`:${problem.map}`);
  if (problem.chord !== null) where.push(JSON.stringify(problem.chord));
  const place = where.length > 0 ? ` (${where.join(" ")})` : "";
  const head = `${problem.line !== null ? `line ${problem.line}` : ""}${place}`.trim();
  return head ? `${head}: ${problem.reason}` : problem.reason;
}

/** The most problems one read collects; the banner shows a few and counts the rest. */
const MAX_PROBLEMS = 10;

/** Whether a line's brackets and strings close on that line (comments ignored). */
function isBalancedLine(line: string): boolean {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === ";") break;
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") depth--;
    if (depth < 0) return false;
  }
  return depth === 0 && !inString;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A value with no brackets: a keyword, nil, a string, or any other atom (a number, a symbol). */
const VALUE_TOKEN = String.raw`(?:"(?:[^"\\]|\\.)*"|[^\s,{}\[\]()";]+)`;

function chordPattern(chord: string): RegExp {
  return new RegExp(`${escapeRegExp(JSON.stringify(chord))}[\\s,]+${VALUE_TOKEN}`);
}

/** The first line holding the chord's string, when the error did not say. */
function locateLine(lines: readonly string[], problem: UserKeysProblem): number | null {
  if (problem.chord === null) return null;
  const needle = JSON.stringify(problem.chord);
  const index = lines.findIndex((line) => line.includes(needle));
  return index < 0 ? null : index + 1;
}

/**
 * The text without the problem's entry, keeping every line and bracket in place: the chord and its
 * value are blanked, or else the whole line is commented out when it is balanced. Null when
 * neither is safe, so the search for more problems stops.
 */
function withoutEntry(lines: readonly string[], problem: UserKeysProblem): string[] | null {
  if (problem.line === null) return null;
  const line = lines[problem.line - 1];
  if (line === undefined) return null;
  const next = [...lines];
  const match = problem.chord !== null ? chordPattern(problem.chord).exec(line) : null;
  if (match) {
    next[problem.line - 1] =
      line.slice(0, match.index) +
      " ".repeat(match[0].length) +
      line.slice(match.index + match[0].length);
    return next;
  }
  if (line.trimStart().startsWith(";") || !isBalancedLine(line)) return null;
  next[problem.line - 1] = `;${line}`;
  return next;
}

function problemOf(error: KeymapError): UserKeysProblem {
  return { line: error.line, map: error.map, chord: error.chord, reason: error.reason };
}

/**
 * Every problem in the user's file, up to a limit. `check` reads and builds the file and throws a
 * KeymapError at the first problem; after each one the offending entry is taken out and the file
 * checked again. A structural error that only the removal caused (no map, no chord) ends the
 * search, as does an entry that cannot be taken out safely.
 */
export function findUserKeyProblems(
  text: string,
  check: (text: string) => void,
): UserKeysProblem[] {
  const problems: UserKeysProblem[] = [];
  let lines = text.split("\n");
  for (let round = 0; problems.length < MAX_PROBLEMS; round++) {
    let error: KeymapError;
    try {
      check(lines.join("\n"));
      break;
    } catch (caught) {
      if (!(caught instanceof KeymapError)) throw caught;
      error = caught;
    }
    const problem = problemOf(error);
    if (round > 0 && problem.map === null && problem.chord === null) break;
    if (problem.line === null) problem.line = locateLine(lines, problem);
    problems.push(problem);
    const next = withoutEntry(lines, problem);
    if (!next) break;
    lines = next;
  }
  // Found in check order (the reader's problems before the keymap's); shown in file order.
  return problems.sort(
    (a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER),
  );
}

/** An Error's message without Electron's IPC wrapping. */
function describeFailure(error: unknown, fallback: string, command: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes(`Unknown desktop command: ${command}`)) return USER_KEYS_TEXT.outdatedDesktop;
  const message = raw.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "").trim();
  return message ? `${fallback}: ${message}` : fallback;
}

export interface UserKeysLoaderDeps {
  source: UserKeymapSource;
  /** Builds the keymap with this user file over the built-in one; throws a KeymapError. */
  build(user: KeyFile | null): Keymap;
  /** Puts a keymap in force. */
  commit(keymap: Keymap): void;
  /** Cancels a pending prefix or count, which may mean something else under the new map. Open
   * views (M-x, help) stay: they show the keymap in force. */
  cancelPending(): void;
  feedback(text: string): void;
  /** The desktop command names, to recognise a desktop app that predates them. */
  readCommand?: string;
  openCommand?: string;
}

export interface UserKeysLoader {
  /** Reads now and on every change; returns the stop function. */
  start(): () => void;
  /** Reads again. `announce`: say "keys.edn reloaded" even when nothing changed. */
  reload(options?: { announce?: boolean }): Promise<void>;
  open(): Promise<void>;
}

export function createUserKeysLoader(deps: UserKeysLoaderDeps): UserKeysLoader {
  const store = useUserKeysStore;
  let readSeq = 0;
  let loaded = false;
  /** The text of the user file in force; null: the built-in keys alone. */
  let appliedText: string | null = null;

  function check(text: string): Keymap {
    return deps.build(readKeyFile(text));
  }

  function showProblems(path: string | null, problems: UserKeysProblem[]) {
    store.setState({ path, problems, hidden: false });
  }

  function applyText(text: string | null): boolean {
    if (text === appliedText) return false;
    deps.commit(deps.build(text === null ? null : readKeyFile(text)));
    deps.cancelPending();
    appliedText = text;
    store.setState({ keymapVersion: store.getState().keymapVersion + 1 });
    return true;
  }

  async function reload(options: { announce?: boolean } = {}): Promise<void> {
    readSeq += 1;
    const seq = readSeq;
    const announce = options.announce ?? false;
    let file: UserKeymapFile | null;
    try {
      file = await deps.source.read();
    } catch (error) {
      if (seq !== readSeq) return;
      const reason = describeFailure(
        error,
        USER_KEYS_TEXT.readFailed,
        deps.readCommand ?? "ypaseo_evil_keymap_read",
      );
      showProblems(store.getState().path, [{ line: null, map: null, chord: null, reason }]);
      return;
    }
    if (seq !== readSeq) return;
    const hadProblems = store.getState().problems.length > 0;
    if (!file) {
      applyText(null);
      store.setState({ path: null, problems: [], hidden: false });
      if (announce) deps.feedback(USER_KEYS_TEXT.builtIn);
      loaded = true;
      return;
    }
    try {
      check(file.text);
    } catch (error) {
      if (!(error instanceof KeymapError)) throw error;
      showProblems(file.path, findUserKeyProblems(file.text, check));
      loaded = true;
      return;
    }
    const changed = applyText(file.text);
    store.setState({ path: file.path, problems: [], hidden: false });
    if (announce || (loaded && (changed || hadProblems))) deps.feedback(USER_KEYS_TEXT.reloaded);
    loaded = true;
  }

  return {
    start() {
      const unsubscribe = deps.source.onChange(() => {
        void reload();
      });
      void reload();
      return unsubscribe;
    },
    reload,
    async open() {
      try {
        await deps.source.open();
      } catch (error) {
        deps.feedback(
          describeFailure(
            error,
            USER_KEYS_TEXT.openFailed,
            deps.openCommand ?? "ypaseo_evil_keymap_open",
          ),
        );
      }
    },
  };
}
