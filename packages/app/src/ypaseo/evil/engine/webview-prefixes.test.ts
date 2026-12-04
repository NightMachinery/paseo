import { describe, expect, it } from "vitest";
import { buildKeymap, effective } from "../keymap/effective";
import { DEFAULT_KEYS } from "../keymap/default-keys";
import { readKeyFile } from "../keymap/keyfile";
import { prefixForStroke, webviewStrokes, withWebviewStrokes } from "./webview-prefixes";

// A :raw map with only the binding every keymap must have.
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

  it("hands Cmd+N, Cmd+M and Cmd+K over from a page, for the recent places and a new workspace", () => {
    const keymap = buildKeymap({
      base: readKeyFile(DEFAULT_KEYS),
      user: null,
      // Every keyword in the file stands in for the registry; the extra mode names do no harm.
      commands: new Set([...DEFAULT_KEYS.matchAll(/:([a-z0-9-]+)/g)].map((match) => match[1])),
    });
    const strokes = webviewStrokes(effective(keymap, ["raw"]), []);
    expect(strokes).toEqual(expect.arrayContaining(["C-\\", "s-n", "s-m", "s-k"]));
    expect(prefixForStroke("s-n")).toMatchObject({ code: "KeyN", meta: true, control: false });
  });
});
