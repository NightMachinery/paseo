// YPaseo fork: see YPASEO.md. Publishes the browser-tab key policy with evil's strokes added
// (webview-prefixes.ts). Stock publishes its policy through withYpaseoEvilWebviewKeys
// (keyboard/internal/sources/index.web.ts); evil republishes the last one when its strokes change.
import { getDesktopHost } from "@/desktop/host";
import type { BrowserKeyboardPolicy } from "@/keyboard/internal/sources/electron-browser";
import { withWebviewStrokes } from "./webview-prefixes";

let stockPolicy: BrowserKeyboardPolicy | null = null;
let strokes: readonly string[] = [];

/** Stock's policy with evil's strokes; remembers stock's for later republishing. */
export function withEvilWebviewKeys(policy: BrowserKeyboardPolicy): BrowserKeyboardPolicy {
  stockPolicy = policy;
  return withWebviewStrokes(policy, strokes);
}

/** Puts the strokes the page must hand over in force ([] while evil is off). */
export function setEvilWebviewStrokes(next: readonly string[]): void {
  const same = next.length === strokes.length && next.every((stroke, i) => strokes[i] === stroke);
  if (same) {
    return;
  }
  strokes = [...next];
  if (stockPolicy) {
    void getDesktopHost()?.browser?.setShortcutPolicy?.(withWebviewStrokes(stockPolicy, strokes));
  }
}
