import { describe, expect, it } from "vitest";
import { DEFAULT_KEYS } from "../keymap/default-keys";
import { buildKeymap } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";
import {
  evilLabelForKeymap,
  preferredChord,
  shortcutKeysOfChord,
  strokeOfShortcutCombo,
} from "./stock-labels";

// Every keyword in the file stands in for the registry; the extra mode names do no harm.
const COMMANDS = new Set([...DEFAULT_KEYS.matchAll(/:([a-z0-9-]+)/g)].map((match) => match[1]));

function keymapWith(user: string | null) {
  return buildKeymap({
    base: readKeyFile(DEFAULT_KEYS),
    user: user === null ? null : readKeyFile(user),
    commands: COMMANDS,
  });
}

const CMD_N = [["mod", "N"]];
const CMD_K = [["mod", "K"]];

describe("stock key labels while modal keys are on", () => {
  it("reads a stock combo as the stroke evil sees", () => {
    expect(strokeOfShortcutCombo(["mod", "N"], true)).toBe("s-n");
    expect(strokeOfShortcutCombo(["mod", "N"], false)).toBe("C-n");
    expect(strokeOfShortcutCombo(["mod", "shift", "N"], true)).toBe("s-N");
    expect(strokeOfShortcutCombo(["alt", "Enter"], true)).toBe("M-RET");
    expect(strokeOfShortcutCombo(["mod", "Digit"], true)).toBeNull();
  });

  it("writes evil chords as stock display keys", () => {
    expect(shortcutKeysOfChord("s-k")).toEqual([["meta", "K"]]);
    expect(shortcutKeysOfChord("SPC SPC")).toEqual([["SPC"], ["SPC"]]);
    expect(shortcutKeysOfChord("C-w h")).toEqual([["ctrl", "W"], ["H"]]);
    expect(shortcutKeysOfChord("G")).toEqual([["shift", "G"]]);
  });

  it("prefers one modified stroke, then the shortest chord", () => {
    expect(preferredChord(["SPC n w", "s-k"])).toBe("s-k");
    expect(preferredChord(["SPC SPC", "SPC s s s"])).toBe("SPC SPC");
    expect(preferredChord([])).toBeNull();
  });

  it("shows Cmd+K for a new workspace and no key for the command center", () => {
    // Cmd+N goes to an older place and Cmd+K makes a workspace; the command center is the
    // keyless stock-command-center (M-x), so its Cmd+K label goes.
    const keymap = keymapWith(null);
    const label = (command: string, stock: string[][]) =>
      evilLabelForKeymap({ keymap, command, stock, isMac: true });
    expect(label("workspace-new", CMD_N)).toEqual([["meta", "K"]]);
    expect(label("stock-command-center", CMD_K)).toBeNull();
  });

  it("leaves a combo evil does not read as stock, and hides one it reads with no key to offer", () => {
    const keymap = keymapWith(null);
    const stock = [["mod", "shift", "F12"]];
    expect(evilLabelForKeymap({ keymap, command: "find", stock, isMac: true })).toBe(stock);
    expect(evilLabelForKeymap({ keymap, command: null, stock: CMD_N, isMac: true })).toBeNull();
    expect(evilLabelForKeymap({ keymap, command: "find", stock: null, isMac: true })).toBeNull();
  });

  it("follows a remap in keys.edn", () => {
    // Give the command center a key of your own: its label shows it.
    const keymap = keymapWith(`{:normal {"SPC o c" :stock-command-center}}`);
    expect(
      evilLabelForKeymap({ keymap, command: "stock-command-center", stock: CMD_K, isMac: true }),
    ).toEqual([["SPC"], ["O"], ["C"]]);
  });
});
