import { describe, expect, it } from "vitest";
import {
  buildKeymap,
  continuations,
  effective,
  lookup,
  primaryKey,
  type Keymap,
} from "./effective";
import { KeymapError, readKeyFile } from "./keyfile";

const COMMANDS = new Set([
  "m-x",
  "escape",
  "tab-next",
  "tab-prev",
  "buffer-kill",
  "git-status",
  "agent-stop",
  "agent-retry",
  "scroll-down",
  "cheatsheet",
]);

const BASE = `{:localleader ["," "SPC m"]
 :normal {"M-x" :m-x "ESC" :escape "SPC b" "buffers" "SPC b k" :buffer-kill
          "g t" :tab-next "g T" :tab-prev "SPC g g" :git-status "j" :scroll-down}
 :chat {"j" :scroll-down}
 :insert {"M-x" :m-x}
 :raw {"C-\\\\ C-n" :escape}
 :agent {"s" :agent-stop "r" :agent-retry}
 :keyless [:cheatsheet]}`;

function build(user: string | null): Keymap {
  return buildKeymap({
    base: readKeyFile(BASE),
    user: user === null ? null : readKeyFile(user),
    commands: COMMANDS,
  });
}

function problem(user: string): KeymapError {
  try {
    build(user);
  } catch (error) {
    if (error instanceof KeymapError) return error;
    throw error;
  }
  throw new Error("expected a KeymapError");
}

const COMMAND_LOOKUP = { label: (id: string) => id, applies: () => true };

describe("buildKeymap", () => {
  it("builds the base file alone", () => {
    const keymap = build(null);
    expect(keymap.localleader).toEqual([",", "SPC m"]);
    expect(keymap.keyless.has("cheatsheet")).toBe(true);
    expect(primaryKey(keymap, "tab-next")).toBe("g t");
  });

  it("prefers a key that works everywhere to a shorter one behind the localleader", () => {
    const keymap = build('{:agent {"D" :buffer-kill}}');
    expect(primaryKey(keymap, "buffer-kill")).toBe("SPC b k");
    expect(primaryKey(keymap, "agent-stop")).toBe(", s");
  });

  it("overlays a user file per map: add, replace, and nil removes only that chord", () => {
    const keymap = build('{:normal {"g t" nil "SPC b n" :tab-next "g p" :tab-prev}}');
    const normal = keymap.maps.get("normal");
    expect(normal?.binds.has("g t")).toBe(false);
    expect(normal?.binds.get("SPC b n")?.command).toBe("tab-next");
    expect(normal?.binds.get("g T")?.command).toBe("tab-prev");
    expect(keymap.maps.get("chat")?.binds.get("j")?.command).toBe("scroll-down");
  });

  it("records what the user's file replaced and removed, for the help views", () => {
    const keymap = build('{:normal\n {"g t" nil\n  "g T" :tab-next\n  "g x" :tab-prev}}');
    expect(keymap.removed).toEqual([{ map: "normal", chord: "g t", command: "tab-next", line: 2 }]);
    const normal = keymap.maps.get("normal");
    expect(normal?.binds.get("g T")).toEqual({
      command: "tab-next",
      userLine: 3,
      replaced: "tab-prev",
    });
    expect(normal?.binds.get("g x")).toEqual({ command: "tab-prev", userLine: 4, replaced: null });
    expect(normal?.binds.get("j")).toEqual({
      command: "scroll-down",
      userLine: null,
      replaced: null,
    });
    expect(build(null).removed).toEqual([]);
  });

  it("rejects unknown command ids with the user's line", () => {
    expect(problem('{:normal\n {"x" :no-such-command}}')).toMatchObject({
      map: "normal",
      chord: "x",
      line: 2,
    });
    expect(problem("{:keyless [:nope]}").map).toBe("keyless");
  });

  it("rejects a chord that both runs a command and starts another", () => {
    expect(problem('{:normal {"g" :tab-next}}').reason).toMatch(/also starts "g t"/);
    expect(problem('{:normal {"SPC b k x" :tab-next}}').reason).toMatch(/also starts/);
  });

  it("reserves ESC, C-g, Command keys, C-[ in insert and leading digits", () => {
    expect(problem('{:normal {"ESC x" :tab-next}}').reason).toMatch(/always backs out/);
    expect(problem('{:normal {"C-g" :tab-next}}').reason).toMatch(/always backs out/);
    expect(problem('{:normal {"s-k" :tab-next}}').reason).toMatch(/Command/);
    expect(problem('{:insert {"C-[" :tab-next}}').reason).toMatch(/leaves the text box/);
    expect(problem('{:normal {"5" :tab-next}}').reason).toMatch(/count/);
    expect(build('{:agent {"5" :agent-stop}}').maps.get("agent")?.binds.has("5")).toBe(true);
  });

  it("requires a modifier first in insert and raw", () => {
    expect(problem('{:insert {"j" :scroll-down}}').reason).toMatch(/C- or M-/);
  });

  it("keeps the required bindings", () => {
    expect(problem('{:normal {"M-x" nil}}').reason).toMatch(/last key for :m-x/);
    expect(problem('{:raw {"C-\\\\ C-n" nil}}').reason).toMatch(/:escape/);
  });

  it("validates labels: no phantom prefixes, none on leaf commands", () => {
    expect(problem('{:normal {"SPC z" "nothing"}}').reason).toMatch(/starts nothing/);
    expect(problem('{:normal {"g t" nil "g t" "x"}}').reason).toMatch(/twice/);
    const keymap = build('{:normal {"SPC b" "my buffers"}}');
    expect(keymap.maps.get("normal")?.labels.get("SPC b")).toBe("my buffers");
  });

  it("rejects a localleader that collides with a normal chord, both ways", () => {
    expect(problem('{:normal {"," :tab-next}}').reason).toMatch(/localleader/);
    expect(problem('{:normal {"SPC m x" :tab-next}}').reason).toMatch(/localleader/);
  });
});

describe("effective", () => {
  it("lets a higher map shadow equal chords and prefix collisions in lower maps", () => {
    const keymap = build('{:chat {"g" :git-status}}');
    const map = effective(keymap, ["chat", "normal"]);
    expect(lookup(map, ["g"]).hit?.command).toBe("git-status");
    expect(lookup(map, ["g"]).more).toBe(false);
    expect(lookup(map, ["j"]).hit?.map).toBe("chat");
  });

  it("puts context maps under every localleader", () => {
    const map = effective(build(null), ["agent", "normal"]);
    expect(lookup(map, [",", "s"]).hit?.command).toBe("agent-stop");
    expect(lookup(map, ["SPC", "m", "r"]).hit?.command).toBe("agent-retry");
    expect(lookup(map, ["SPC", "m"]).more).toBe(true);
    expect(map.labels.get(",")).toBe("agent");
  });

  it("lists continuations with groups labelled and commands that apply", () => {
    const map = effective(build(null), ["normal"]);
    expect(continuations(map, ["SPC"], COMMAND_LOOKUP)).toEqual([
      { key: "b", label: "buffers", kind: "group" },
      { key: "g", label: "prefix", kind: "group" },
    ]);
    const onlyNext = { label: (id: string) => id, applies: (id: string) => id === "tab-next" };
    expect(continuations(map, ["g"], onlyNext)).toEqual([
      { key: "t", label: "tab-next", kind: "command", command: "tab-next" },
    ]);
  });
});
