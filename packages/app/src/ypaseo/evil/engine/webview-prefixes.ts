// YPaseo fork: see YPASEO.md. Keys pressed in a browser tab's page go to the page, not the app:
// the desktop app hands a key over only when it matches the published prefix list, which stock
// builds from its own shortcuts. Evil adds the strokes that can start a `:raw` or `:global`
// sequence (by default `C-\`, the exit chord's first stroke, and `M-x`; with modal keys off the
// `:global` ones only), and while such a sequence is half typed from the page, the strokes that
// can follow it (`C-n`) and `C-g` to cancel. Plain keys stay with the page.
import type {
  BrowserKeyboardPolicy,
  BrowserShortcutPrefix,
} from "@/keyboard/internal/sources/electron-browser";
import { isModifiedStroke } from "../keymap/chord";
import { startsWith, type EffectiveMap } from "../keymap/effective";

/** Cancels a half-typed sequence from the page, which has no other way to reach evil. */
const CANCEL_STROKE = "C-g";

// The US key for each punctuation character a chord can name.
const PUNCTUATION_CODES: Readonly<Record<string, string>> = {
  "\\": "Backslash",
  "'": "Quote",
  ";": "Semicolon",
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  "[": "BracketLeft",
  "]": "BracketRight",
  "-": "Minus",
  "=": "Equal",
  "`": "Backquote",
};

function codeFor(character: string): string | null {
  if (/^[a-zA-Z]$/.test(character)) {
    return `Key${character.toUpperCase()}`;
  }
  if (/^[0-9]$/.test(character)) {
    return `Digit${character}`;
  }
  return PUNCTUATION_CODES[character] ?? null;
}

/**
 * The prefix that hands one stroke over ("C-\\" is Control with the backslash key), matched by the
 * character typed or, on another layout, by the physical key. Null for a stroke a prefix cannot
 * name (a named key such as RET, or a shifted punctuation character).
 */
export function prefixForStroke(stroke: string): BrowserShortcutPrefix | null {
  const parts = /^((?:C-|M-|s-)*)(.)$/.exec(stroke);
  if (!parts) {
    return null;
  }
  const [, modifiers, character] = parts;
  const code = codeFor(character);
  if (!code) {
    return null;
  }
  return {
    alt: modifiers.includes("M-"),
    code,
    codeFallback: true,
    control: modifiers.includes("C-"),
    key: character.toLowerCase(),
    meta: modifiers.includes("s-"),
    shift: /^[A-Z]$/.test(character),
  };
}

/**
 * The strokes the page must hand over now. Idle: the modified strokes that start a sequence in
 * map (`:raw` above `:global`, or `:global` alone with modal keys off). pending: a sequence half typed from the page; the strokes that can follow
 * it in its frozen map, and the cancel stroke.
 */
export function webviewStrokes(map: EffectiveMap, pending: readonly string[]): string[] {
  const next = new Set<string>();
  for (const binding of map.binds) {
    if (startsWith(binding.seq, pending)) {
      next.add(binding.seq[pending.length]);
    }
  }
  if (pending.length > 0) {
    next.add(CANCEL_STROKE);
    return [...next];
  }
  return [...next].filter(isModifiedStroke);
}

/** The policy with evil's strokes added to the prefixes the page hands over. */
export function withWebviewStrokes(
  policy: BrowserKeyboardPolicy,
  strokes: readonly string[],
): BrowserKeyboardPolicy {
  const extra = strokes.flatMap((stroke) => {
    const prefix = prefixForStroke(stroke);
    return prefix ? [prefix] : [];
  });
  return extra.length > 0 ? { ...policy, prefixes: [...policy.prefixes, ...extra] } : policy;
}
