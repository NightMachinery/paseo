// YPaseo fork: see YPASEO.md. Chords in Doom notation for evil, the modal key layer
// (~/.agents design: "SPC b p", "C-w h", "M-x"). A chord is up to four strokes separated by
// single spaces; each stroke has one canonical spelling so that "C-x" and "Ctrl+x", or "S-g" and
// "G", compare equal. Strokes typed on the keyboard are read by physical key (event.code), so a
// non-Latin layout and macOS Option (which turns Option-x into "≈") still give "x" and "M-x".

export const MAX_STROKES = 4;

export class ChordSyntaxError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.name = "ChordSyntaxError";
    this.reason = reason;
  }
}

// Named keys, lowercased, to Doom's spelling. Purple's and the long names are aliases.
const NAMED_KEYS: ReadonlyMap<string, string> = new Map([
  ["spc", "SPC"],
  ["ret", "RET"],
  ["esc", "ESC"],
  ["tab", "TAB"],
  ["del", "DEL"],
  ["backspace", "DEL"],
  ["<delete>", "<delete>"],
  ["delete", "<delete>"],
  ["<up>", "<up>"],
  ["up", "<up>"],
  ["<down>", "<down>"],
  ["down", "<down>"],
  ["<left>", "<left>"],
  ["left", "<left>"],
  ["<right>", "<right>"],
  ["right", "<right>"],
  ["<home>", "<home>"],
  ["home", "<home>"],
  ["<end>", "<end>"],
  ["end", "<end>"],
  ["<prior>", "<prior>"],
  ["pgup", "<prior>"],
  ["<next>", "<next>"],
  ["pgdown", "<next>"],
]);

const FUNCTION_KEY = /^<?f([1-9]|[12][0-9]|3[0-5])>?$/i;

type Modifier = "ctrl" | "meta" | "super" | "shift";

const SHORT_MODIFIERS: Readonly<Record<string, Modifier>> = {
  C: "ctrl",
  M: "meta",
  s: "super",
  S: "shift",
};

const LONG_MODIFIERS: Readonly<Record<string, Modifier>> = {
  ctrl: "ctrl",
  alt: "meta",
  super: "super",
  shift: "shift",
};

interface ModifierSet {
  ctrl: boolean;
  meta: boolean;
  super: boolean;
  shift: boolean;
}

function splitModifier(rest: string): { modifier: Modifier; rest: string } | null {
  const short = /^([CMSs])-(.+)$/.exec(rest);
  if (short) {
    return { modifier: SHORT_MODIFIERS[short[1]], rest: short[2] };
  }
  const long = /^(ctrl|alt|shift|super)\+(.+)$/i.exec(rest);
  if (long) {
    return { modifier: LONG_MODIFIERS[long[1].toLowerCase()], rest: long[2] };
  }
  return null;
}

function namedKey(name: string): string | null {
  const known = NAMED_KEYS.get(name.toLowerCase());
  if (known) {
    return known;
  }
  const fn = name.length > 1 ? FUNCTION_KEY.exec(name) : null;
  return fn ? `<f${fn[1]}>` : null;
}

function spell(mods: ModifierSet, key: string, named: boolean): string {
  const ctrl = mods.ctrl ? "C-" : "";
  const meta = mods.meta ? "M-" : "";
  const sup = mods.super ? "s-" : "";
  const shift = named && mods.shift ? "S-" : "";
  return `${ctrl}${meta}${sup}${shift}${key}`;
}

/**
 * One stroke in its canonical spelling: modifiers in the order C- M- s- S-, a shifted letter as
 * the capital ("S-g" and "G" are both "G"), named keys as Doom writes them. Shift with any other
 * printable key is written as the character it types ("?", not "S-/").
 */
export function normalizeStroke(raw: string): string {
  const mods: ModifierSet = { ctrl: false, meta: false, super: false, shift: false };
  let rest = raw;
  for (let next = splitModifier(rest); next; next = splitModifier(rest)) {
    if (mods[next.modifier]) {
      throw new ChordSyntaxError(`"${raw}" names a modifier twice`);
    }
    mods[next.modifier] = true;
    rest = next.rest;
  }
  const named = namedKey(rest);
  if (named) {
    if (named === "SPC" && mods.shift) {
      throw new ChordSyntaxError(`"${raw}": Shift with Space types a space`);
    }
    return spell(mods, named, true);
  }
  if ([...rest].length !== 1) {
    throw new ChordSyntaxError(`"${raw}": unknown key "${rest}"`);
  }
  let key = rest;
  if (/^[A-Z]$/.test(key)) {
    mods.shift = true;
    key = key.toLowerCase();
  }
  if (mods.shift) {
    if (!/^[a-z]$/.test(key)) {
      throw new ChordSyntaxError(`"${raw}": write the character Shift types, not S-`);
    }
    key = key.toUpperCase();
  }
  return spell(mods, key, false);
}

/** A chord's strokes, each canonical. */
export function normalizeChord(raw: string): string[] {
  if (raw === "") {
    throw new ChordSyntaxError("a chord must be a non-empty string");
  }
  const parts = raw.split(" ");
  if (parts.some((part) => part === "")) {
    throw new ChordSyntaxError(`"${raw}": separate strokes with single spaces`);
  }
  if (parts.length > MAX_STROKES) {
    throw new ChordSyntaxError(`"${raw}": more than ${MAX_STROKES} strokes`);
  }
  return parts.map(normalizeStroke);
}

/** Whether a stroke carries Control, Meta (Alt/Option) or Super: the only strokes evil reads first
 * while a text box or a raw surface has focus. */
export function isModifiedStroke(stroke: string): boolean {
  return /^(C-|M-|s-)/.test(stroke);
}

/** The fields of a keydown that decide its stroke. */
export interface StrokeEvent {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

const NAMED_EVENT_KEYS: Readonly<Record<string, string>> = {
  " ": "SPC",
  Enter: "RET",
  Escape: "ESC",
  Tab: "TAB",
  Backspace: "DEL",
  Delete: "<delete>",
  ArrowDown: "<down>",
  ArrowUp: "<up>",
  ArrowLeft: "<left>",
  ArrowRight: "<right>",
  PageDown: "<next>",
  PageUp: "<prior>",
  Home: "<home>",
  End: "<end>",
};

const NAMED_EVENT_CODES: Readonly<Record<string, string>> = {
  Space: "SPC",
  Enter: "RET",
  NumpadEnter: "RET",
  Escape: "ESC",
  Tab: "TAB",
  Backspace: "DEL",
  Delete: "<delete>",
  ArrowDown: "<down>",
  ArrowUp: "<up>",
  ArrowLeft: "<left>",
  ArrowRight: "<right>",
  PageDown: "<next>",
  PageUp: "<prior>",
  Home: "<home>",
  End: "<end>",
};

// The characters a US layout types on each punctuation and digit key, unshifted and shifted.
const PHYSICAL_CHARACTERS: Readonly<Record<string, readonly [string, string]>> = {
  Quote: ["'", '"'],
  Semicolon: [";", ":"],
  Comma: [",", "<"],
  Period: [".", ">"],
  Slash: ["/", "?"],
  Backslash: ["\\", "|"],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  Backquote: ["`", "~"],
  Digit1: ["1", "!"],
  Digit2: ["2", "@"],
  Digit3: ["3", "#"],
  Digit4: ["4", "$"],
  Digit5: ["5", "%"],
  Digit6: ["6", "^"],
  Digit7: ["7", "&"],
  Digit8: ["8", "*"],
  Digit9: ["9", "("],
  Digit0: ["0", ")"],
};

const LONE_MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "OS",
  "Fn",
]);

function physicalCharacter(event: StrokeEvent): string | null {
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter) {
    return event.shiftKey ? letter[1] : letter[1].toLowerCase();
  }
  const pair = PHYSICAL_CHARACTERS[event.code];
  if (pair) {
    return event.shiftKey ? pair[1] : pair[0];
  }
  return null;
}

function eventFunctionKey(event: StrokeEvent): string | null {
  const fn = /^F([1-9]|[12][0-9]|3[0-5])$/.exec(event.key) ?? /^F([0-9]+)$/.exec(event.code);
  return fn ? `<f${fn[1]}>` : null;
}

/**
 * The stroke a keydown types, or null for a lone modifier, a dead key or a key evil has no name
 * for. Letters, digits and punctuation are the ASCII character typed, else the physical key's.
 */
export function strokeFromEvent(event: StrokeEvent): string | null {
  if (LONE_MODIFIER_KEYS.has(event.key)) {
    return null;
  }
  const mods: ModifierSet = {
    ctrl: event.ctrlKey,
    meta: event.altKey,
    super: event.metaKey,
    shift: event.shiftKey,
  };
  const named =
    NAMED_EVENT_CODES[event.code] ?? NAMED_EVENT_KEYS[event.key] ?? eventFunctionKey(event);
  if (named) {
    const shiftCounts = named !== "SPC" && mods.shift;
    return spell({ ...mods, shift: shiftCounts }, named, true);
  }
  // The character typed when it is printable ASCII (Shift, Caps Lock and Dvorak all count); the
  // key's US position when it is not (a Persian or Russian layout, macOS Option's ≈ for M-x).
  const typed = [...event.key].length === 1 ? event.key : null;
  const asciiTyped = typed !== null && /^[\x21-\x7e]$/.test(typed) ? typed : null;
  const character = asciiTyped ?? physicalCharacter(event) ?? typed;
  if (character === null) {
    return null;
  }
  const key =
    mods.ctrl && /^[A-Z]$/.test(character) && !mods.shift ? character.toLowerCase() : character;
  return spell({ ...mods, shift: false }, key, false);
}
