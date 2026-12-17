// YPaseo fork: see YPASEO.md. Two ways help views keep alternative keys readable:
//   - rowKeys picks, for a row naming several commands, keys that share a prefix when the keymap
//     has them (`C-w h` `C-w j` `C-w k` `C-w l` rather than `h` `C-w j` `C-w k` `l`);
//   - groupKeys folds chords that differ only in their last stroke, so the shared strokes show
//     once (`C-w` then `h / j / k / l`).
// Pure, so the cheatsheet's choice is unit-tested.
import {
  CHEATSHEET_CARDS,
  cheatsheetNow,
  type CheatsheetCard,
  type CheatsheetCardNow,
} from "../commands/help";
import { GLOBAL_MAP, REGION_MAPS, type MapName } from "../keymap/keyfile";
import { allBindings, primaryKey, type Keymap } from "../keymap/effective";

/** Normal-mode maps: the keys a cheatsheet row teaches (:global's work in Normal mode too). */
const NORMAL_MAPS: ReadonlySet<MapName> = new Set<MapName>(["normal", ...REGION_MAPS, GLOBAL_MAP]);

/** All strokes but the last, joined; "" for a single stroke. */
function prefixOf(chord: string): string {
  const strokes = chord.split(" ");
  return strokes.slice(0, -1).join(" ");
}

/** The Normal-mode keys of a command (no localleader, dialog or text-box keys), shortest first. */
function plainKeys(keymap: Keymap, command: string): string[] {
  return allBindings(keymap)
    .filter((binding) => binding.command === command && NORMAL_MAPS.has(binding.map))
    .sort((a, b) => a.seq.length - b.seq.length)
    .map((binding) => binding.keys);
}

/**
 * One key per command for a row that shows several commands. Each command's primary key, unless
 * those do not share a prefix and other keys of theirs do: then the keys with the shortest shared
 * prefix. Null when a command has no key.
 */
export function rowKeys(keymap: Keymap, commands: readonly string[]): string[] | null {
  const primary = commands.map((command) => primaryKey(keymap, command));
  if (!primary.every(Boolean)) {
    return null;
  }
  if (commands.length < 2 || new Set(primary.map(prefixOf)).size === 1) {
    return primary;
  }
  const options = commands.map((command) => plainKeys(keymap, command));
  const prefixes = [...new Set(options[0].map(prefixOf))].sort(
    (a, b) => a.split(" ").length - b.split(" ").length || a.length - b.length,
  );
  for (const prefix of prefixes) {
    const picked = options.map((keys) => keys.find((key) => prefixOf(key) === prefix) ?? null);
    if (picked.every((key): key is string => key !== null)) {
      return picked;
    }
  }
  return primary;
}

/** Shared leading strokes, then the last strokes that may follow them. */
export interface KeyGroup {
  prefix: readonly string[];
  finals: readonly string[];
}

/** Folds neighbouring chords with the same leading strokes into one group. */
export function groupKeys(keys: readonly string[]): KeyGroup[] {
  const groups: { prefix: string[]; finals: string[] }[] = [];
  for (const chord of keys) {
    const strokes = chord.split(" ");
    const prefix = strokes.slice(0, -1);
    const final = strokes.at(-1) ?? "";
    const last = groups.at(-1);
    if (last && last.prefix.join(" ") === prefix.join(" ")) {
      last.finals.push(final);
    } else {
      groups.push({ prefix, finals: [final] });
    }
  }
  return groups;
}

/**
 * The cheatsheet's cards (commands/help.ts) with each row of several commands showing keys that
 * share a prefix where the keymap has them (rowKeys).
 */
export function cheatsheetCards(
  keymap: Keymap,
  cards: readonly CheatsheetCard[] = CHEATSHEET_CARDS,
): CheatsheetCardNow[] {
  return cheatsheetNow(keymap, cards).map((card) => {
    const entries = cards.find((source) => source.title === card.title)?.entries ?? [];
    return {
      title: card.title,
      rows: card.rows.map((row) => {
        const entry = entries.find((source) => source.text === row.text);
        const keys = entry?.kind === "commands" ? rowKeys(keymap, entry.commands) : null;
        return keys ? { keys, text: row.text } : row;
      }),
    };
  });
}
