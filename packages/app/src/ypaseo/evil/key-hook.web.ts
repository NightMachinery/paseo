// YPaseo fork: see YPASEO.md. Called from the stock pipeline's beforeResolve
// (keyboard/use-shortcuts.ts). True: stock must not resolve this key.
import type { KeyboardSourceInput } from "@/keyboard/internal/sources/contract";
import type { BrowserKeyboardPolicy } from "@/keyboard/internal/sources/electron-browser";
import { recentListKey } from "./commands/recent-places.web";
import { handleEvilKey, setStockChordPending } from "./engine/controller.web";
import { withEvilWebviewKeys } from "./engine/webview-keys.web";

export function ypaseoEvilKeyDown(input: KeyboardSourceInput): boolean {
  return handleEvilKey(input);
}

/**
 * Called before the open overlays see a key: the held list of recent places takes its own keys,
 * also over a sidebar hover card, which closes on Escape too. True: nothing else reads the key.
 */
export function ypaseoEvilClaimKeyDown(event: KeyboardSourceInput["event"]): boolean {
  return recentListKey(event);
}

/** Called from the stock pipeline's chordChanged: whether a stock chord is half typed. */
export function ypaseoEvilStockChord(pending: boolean): void {
  setStockChordPending(pending);
}

/** Called where stock publishes the browser-tab key policy: adds the strokes evil needs from a page. */
export function withYpaseoEvilWebviewKeys(policy: BrowserKeyboardPolicy): BrowserKeyboardPolicy {
  return withEvilWebviewKeys(policy);
}
