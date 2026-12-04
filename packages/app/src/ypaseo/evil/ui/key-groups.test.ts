import { describe, expect, it } from "vitest";
import { buildKeymap } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";
import { groupKeys, rowKeys } from "./key-groups";

const COMMANDS = [
  "m-x",
  "escape",
  "pane-left",
  "pane-down",
  "pane-up",
  "pane-right",
  "tab-next",
  "tab-prev",
];

/** The bindings every keymap must keep. */
const REQUIRED = `"M-x" :m-x`;
const RAW = `:raw {"C-\\\\ C-n" :escape}`;

function keymapOf(text: string) {
  return buildKeymap({ base: readKeyFile(text), user: null, commands: new Set(COMMANDS) });
}

const KEYS = `{:normal {${REQUIRED} "C-w" "window"
          "C-w h" :pane-left "C-w j" :pane-down "C-w k" :pane-up "C-w l" :pane-right
          "g" "go" "g t" :tab-next "g T" :tab-prev}
 :chat {"h" :pane-left "l" :pane-right}
 ${RAW}}`;

describe("rowKeys", () => {
  it("prefers keys that share a prefix over mixed primary keys", () => {
    const keymap = keymapOf(KEYS);
    expect(rowKeys(keymap, ["pane-left", "pane-down", "pane-up", "pane-right"])).toEqual([
      "C-w h",
      "C-w j",
      "C-w k",
      "C-w l",
    ]);
  });

  it("keeps primary keys that already share a prefix", () => {
    const keymap = keymapOf(KEYS);
    expect(rowKeys(keymap, ["tab-next", "tab-prev"])).toEqual(["g t", "g T"]);
    expect(rowKeys(keymap, ["pane-left"])).toEqual(["h"]);
  });

  it("is null when a command has no key", () => {
    const keymap = keymapOf(`{:normal {${REQUIRED} "g" "go" "g t" :tab-next} ${RAW}}`);
    expect(rowKeys(keymap, ["tab-next", "tab-prev"])).toBeNull();
  });
});

describe("groupKeys", () => {
  it("shows shared leading strokes once", () => {
    expect(groupKeys(["C-w h", "C-w j", "C-w k", "C-w l"])).toEqual([
      { prefix: ["C-w"], finals: ["h", "j", "k", "l"] },
    ]);
  });

  it("keeps chords with different leading strokes apart", () => {
    expect(groupKeys(["SPC b p", "p"])).toEqual([
      { prefix: ["SPC", "b"], finals: ["p"] },
      { prefix: [], finals: ["p"] },
    ]);
    expect(groupKeys(["j", "k"])).toEqual([{ prefix: [], finals: ["j", "k"] }]);
  });
});
