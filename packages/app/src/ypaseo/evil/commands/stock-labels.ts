// YPaseo fork: see YPASEO.md. What Paseo's own key labels show while modal keys are on. Stock
// shows a shortcut's combo in its dialog, in tooltips and in the command center. While evil is on,
// a combo whose first stroke evil binds (Cmd+N, Cmd+K) no longer does what the label says, so the
// label shows the key that runs the same action in evil instead (Cmd+K for a new workspace), or
// nothing when evil has no key for it (the command center, keyless in M-x). Combos evil leaves
// alone keep their stock label. Everything here is derived from the keymap in force, so a remap in
// keys.edn shows. shortcut-labels.web.ts feeds it the stock tables and the keymap.

import { normalizeStroke } from "../keymap/chord";
import { effective, type EffectiveMap, type Keymap } from "../keymap/effective";
import { GLOBAL_MAP } from "../keymap/keyfile";

/** One display key as stock writes it (utils/format-shortcut.ts): "mod", "shift", "N", "Enter". */
type ShortcutKey = string;

const STOCK_MODIFIERS: Readonly<Record<string, string>> = {
  ctrl: "C-",
  alt: "M-",
  meta: "s-",
  shift: "S-",
};

/** Stock key names that evil spells another way. */
const STOCK_NAMED: Readonly<Record<string, string>> = {
  Enter: "RET",
  Escape: "ESC",
  Esc: "ESC",
  Space: "SPC",
  Backspace: "DEL",
  Delete: "<delete>",
  Up: "<up>",
  Down: "<down>",
  Left: "<left>",
  Right: "<right>",
};

/**
 * The evil stroke a stock display combo types ("mod" + "N" is "s-n" on a Mac, "C-n" elsewhere),
 * or null for a key evil cannot name (the `Digit` wildcard).
 */
export function strokeOfShortcutCombo(
  combo: readonly ShortcutKey[],
  isMac: boolean,
): string | null {
  const modifiers = new Set<string>();
  let key: string | null = null;
  for (const part of combo) {
    if (part === "mod") {
      modifiers.add(isMac ? "s-" : "C-");
    } else if (STOCK_MODIFIERS[part]) {
      modifiers.add(STOCK_MODIFIERS[part]);
    } else {
      key = part;
    }
  }
  if (key === null) {
    return null;
  }
  const spelled = STOCK_NAMED[key] ?? (key.length === 1 ? key.toLowerCase() : key);
  const order = ["C-", "M-", "s-", "S-"].filter((modifier) => modifiers.has(modifier));
  try {
    return normalizeStroke(`${order.join("")}${spelled}`);
  } catch {
    return null;
  }
}

const EVIL_NAMED_DISPLAY: Readonly<Record<string, ShortcutKey>> = {
  RET: "Enter",
  ESC: "Esc",
  TAB: "Tab",
  DEL: "Backspace",
  "<up>": "Up",
  "<down>": "Down",
  "<left>": "Left",
  "<right>": "Right",
};

/** One evil stroke as stock display keys: "s-k" is ["meta", "K"], "SPC" stays "SPC". */
export function shortcutComboOfStroke(stroke: string): ShortcutKey[] {
  const keys: ShortcutKey[] = [];
  let rest = stroke;
  for (;;) {
    const match = /^(C-|M-|s-|S-)(.+)$/.exec(rest);
    if (!match) break;
    if (match[1] === "C-") keys.push("ctrl");
    if (match[1] === "M-") keys.push("alt");
    if (match[1] === "s-") keys.push("meta");
    if (match[1] === "S-") keys.push("shift");
    rest = match[2];
  }
  if (/^[A-Z]$/.test(rest)) {
    keys.push("shift", rest);
  } else if (rest.length === 1) {
    keys.push(rest.toUpperCase());
  } else {
    keys.push(EVIL_NAMED_DISPLAY[rest] ?? rest);
  }
  return keys;
}

/** A chord from the keymap ("SPC n w") as stock display keys, one combo per stroke. */
export function shortcutKeysOfChord(chord: string): ShortcutKey[][] {
  return chord.split(" ").map(shortcutComboOfStroke);
}

/** The key to show for a command: a one-stroke chord with a modifier first (Cmd+K over
 * SPC n w), then the shortest; null when the command has no key. */
export function preferredChord(chords: readonly string[]): string | null {
  const strokes = (chord: string) => chord.split(" ");
  const modified = (chord: string) => /^(C-|M-|s-)/.test(chord) && strokes(chord).length === 1;
  const sorted = [...chords].sort(
    (left, right) =>
      Number(modified(right)) - Number(modified(left)) ||
      strokes(left).length - strokes(right).length,
  );
  return sorted[0] ?? null;
}

export interface EvilStockLabelInput {
  /** The keys stock would show, null for none. */
  stock: ShortcutKey[][] | null;
  /** Evil's command for the stock action (commands/stock.ts), null when it has none. */
  command: string | null;
  /** Whether evil reads this stroke itself while it is on, so stock never sees it. */
  taken: (stroke: string) => boolean;
  /** The chords that run an evil command. */
  chordsFor: (command: string) => readonly string[];
  isMac: boolean;
}

/** The keys to show for a stock shortcut while modal keys are on. */
export function evilStockLabel(input: EvilStockLabelInput): ShortcutKey[][] | null {
  const first = input.stock?.[0];
  if (!input.stock || !first) {
    return input.stock;
  }
  const stroke = strokeOfShortcutCombo(first, input.isMac);
  if (stroke === null || !input.taken(stroke)) {
    return input.stock;
  }
  const chord = input.command ? preferredChord(input.chordsFor(input.command)) : null;
  return chord ? shortcutKeysOfChord(chord) : null;
}

interface KeymapLabelFacts {
  /** The first strokes evil reads in Normal and Insert mode (:global included). */
  taken: ReadonlySet<string>;
  /** Normal mode's chords for each command (:global included). */
  chords: ReadonlyMap<string, readonly string[]>;
}

const factsCache = new WeakMap<Keymap, KeymapLabelFacts>();

function factsOf(keymap: Keymap): KeymapLabelFacts {
  let facts = factsCache.get(keymap);
  if (!facts) {
    const normal = effective(keymap, ["normal", GLOBAL_MAP]);
    const maps: EffectiveMap[] = [normal, effective(keymap, ["insert", GLOBAL_MAP])];
    const chords = new Map<string, string[]>();
    for (const binding of normal.binds) {
      chords.set(binding.command, [...(chords.get(binding.command) ?? []), binding.keys]);
    }
    facts = {
      taken: new Set(maps.flatMap((map) => map.binds.map((binding) => binding.seq[0]))),
      chords,
    };
    factsCache.set(keymap, facts);
  }
  return facts;
}

/** evilStockLabel with what a keymap takes and binds: the keymap in force, the user's file
 * included. */
export function evilLabelForKeymap(input: {
  keymap: Keymap;
  command: string | null;
  stock: ShortcutKey[][] | null;
  isMac: boolean;
}): ShortcutKey[][] | null {
  const facts = factsOf(input.keymap);
  return evilStockLabel({
    stock: input.stock,
    command: input.command,
    taken: (stroke) => facts.taken.has(stroke),
    chordsFor: (command) => facts.chords.get(command) ?? [],
    isMac: input.isMac,
  });
}
