import { describe, expect, it } from "vitest";
import { buildKeymap, effective } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";
import { prefixForStroke, webviewStrokes, withWebviewStrokes } from "./webview-prefixes";

// The default keymap's :raw map (default-keys.ts), with the binding every keymap must have.
const KEYS = `{:normal {"M-x" :m-x} :raw {"C-\\\\ C-n" :escape}}`;

describe("webview keys", () => {
  it("names Control with the backslash key, by character or by physical key", () => {
    expect(prefixForStroke("C-\\")).toEqual({
      alt: false,
      code: "Backslash",
      codeFallback: true,
      control: true,
      key: "\\",
      meta: false,
      shift: false,
    });
    expect(prefixForStroke("C-n")).toMatchObject({ code: "KeyN", key: "n", control: true });
    expect(prefixForStroke("M-G")).toMatchObject({ code: "KeyG", alt: true, shift: true });
    expect(prefixForStroke("RET")).toBeNull();
    expect(prefixForStroke("C-RET")).toBeNull();
  });

  it("hands over the raw map's first strokes when idle, and what follows once one is typed", () => {
    const keymap = buildKeymap({
      base: readKeyFile(KEYS),
      user: null,
      commands: new Set(["m-x", "escape"]),
    });
    const raw = effective(keymap, ["raw"]);
    expect(webviewStrokes(raw, [])).toEqual(["C-\\"]);
    expect(webviewStrokes(raw, ["C-\\"]).sort()).toEqual(["C-g", "C-n"]);
  });

  it("adds evil's prefixes to stock's and leaves stock's policy alone without any", () => {
    const stock = { menuPrefixes: [], prefixes: [prefixForStroke("s-t")].flatMap((p) => p ?? []) };
    expect(withWebviewStrokes(stock, [])).toBe(stock);
    const merged = withWebviewStrokes(stock, ["C-\\"]);
    expect(merged.prefixes.map((p) => p.code)).toEqual(["KeyT", "Backslash"]);
    expect(merged.menuPrefixes).toEqual([]);
  });
});
