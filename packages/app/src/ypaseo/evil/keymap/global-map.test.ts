// YPaseo fork: see YPASEO.md. The `:global` map: what the built-in keymap puts there, its place
// below every other map, its validation, the off-mode dispatch (only `:global` read, as a raw
// surface), what a browser page hands over, and how the help views show it.
import { describe, expect, it } from "vitest";
import { bindingSections, describeKeyStep, globalCard, GLOBAL_CARD_TITLE } from "../commands/help";
import { globalOnlyEnv, IDLE, step, type CommandEnv } from "../engine/machine";
import { prefixForStroke, webviewStrokes } from "../engine/webview-prefixes";
import { strokeFromEvent } from "./chord";
import { DEFAULT_KEYS } from "./default-keys";
import { buildKeymap, continuations, effective, lookup, type Keymap } from "./effective";
import { GLOBAL_MAP, KeymapError, readKeyFile, type MapName } from "./keyfile";

// Every keyword in the file stands in for the registry; the extra mode names do no harm.
const COMMANDS = new Set([
  ...[...DEFAULT_KEYS.matchAll(/:([a-z0-9-]+)/g)].map((match) => match[1]),
  "settings",
]);

function build(user: string | null): Keymap {
  return buildKeymap({
    base: readKeyFile(DEFAULT_KEYS),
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

function commandOf(keymap: Keymap, stack: readonly MapName[], keys: string) {
  const hit = lookup(effective(keymap, stack), keys.split(" ")).hit;
  return hit ? { command: hit.command, map: hit.map } : null;
}

const KEYMAP = build(null);

describe("the built-in :global map", () => {
  it("holds M-x and M-RET, and the mode maps no longer copy them", () => {
    const global = KEYMAP.maps.get(GLOBAL_MAP)?.binds;
    expect(global?.get("M-x")?.command).toBe("m-x");
    expect(global?.get("M-RET")?.command).toBe("workspace-switch");
    for (const map of ["normal", "insert", "raw"] as const) {
      expect(KEYMAP.maps.get(map)?.binds.has("M-x")).toBe(false);
      expect(KEYMAP.maps.get(map)?.binds.has("M-RET")).toBe(false);
    }
    // The dialog keeps its own M-x, and s-n / s-m / s-k stay where they were.
    expect(KEYMAP.maps.get("dialog")?.binds.get("M-x")?.command).toBe("dialog-m-x");
    expect(KEYMAP.maps.get("insert")?.binds.get("s-n")?.command).toBe("recent-older");
  });
});

describe("precedence", () => {
  it("is read in every mode, below the mode, region and context maps", () => {
    for (const stack of [
      ["normal", GLOBAL_MAP],
      ["chat", "normal", GLOBAL_MAP],
      ["insert", GLOBAL_MAP],
      ["raw", GLOBAL_MAP],
    ] as MapName[][]) {
      expect(commandOf(KEYMAP, stack, "M-x")).toEqual({ command: "m-x", map: GLOBAL_MAP });
      expect(commandOf(KEYMAP, stack, "M-RET")?.command).toBe("workspace-switch");
    }
    expect(commandOf(KEYMAP, ["dialog", GLOBAL_MAP], "M-x")).toEqual({
      command: "dialog-m-x",
      map: "dialog",
    });
    expect(commandOf(KEYMAP, ["dialog", GLOBAL_MAP], "M-RET")?.map).toBe(GLOBAL_MAP);
  });

  it("lets any other map shadow a global chord, exactly or as a prefix", () => {
    const keymap = build(`{:insert {"M-x" :tab-next}
                           :global {"C-c x" :settings "C-M-s" :settings}}`);
    expect(commandOf(keymap, ["insert", GLOBAL_MAP], "M-x")?.command).toBe("tab-next");
    expect(commandOf(keymap, ["normal", GLOBAL_MAP], "M-x")?.command).toBe("m-x");
    // :insert binds C-c (stop the agent), which hides the global C-c x there.
    expect(commandOf(keymap, ["insert", GLOBAL_MAP], "C-c")?.command).toBe("agent-stop");
    expect(commandOf(keymap, ["insert", GLOBAL_MAP], "C-c x")).toBeNull();
    expect(commandOf(keymap, ["normal", GLOBAL_MAP], "C-c x")?.command).toBe("settings");
    expect(commandOf(keymap, ["insert", GLOBAL_MAP], "C-M-s")?.command).toBe("settings");
  });
});

describe("validation", () => {
  it("needs C-, M- or s- on the first stroke, in the user file and the built-in file", () => {
    expect(problem('{:global {"j" :scroll-down}}').reason).toMatch(/:global .*C- or M-/);
    expect(problem('{:global {"SPC x" :scroll-down}}').map).toBe(GLOBAL_MAP);
    expect(() =>
      buildKeymap({
        base: readKeyFile('{:normal {":" :m-x} :raw {"C-\\\\ C-n" :escape} :global {"x" :m-x}}'),
        user: null,
        commands: COMMANDS,
      }),
    ).toThrow(/C- or M-/);
    expect(build('{:global {"M-g g" :settings}}').maps.get(GLOBAL_MAP)?.binds.has("M-g g")).toBe(
      true,
    );
  });

  it("reserves what :insert reserves", () => {
    expect(problem('{:global {"C-[" :settings}}').reason).toMatch(/leaves the text box/);
    expect(problem('{:global {"C-g" :settings}}').reason).toMatch(/always backs out/);
    expect(problem('{:global {"s-j" :settings}}').reason).toMatch(/Command/);
  });

  it("lets :global keep the required M-x, and requires one somewhere", () => {
    expect(() => build('{:normal {":" nil "SPC :" nil}}')).not.toThrow();
    expect(problem('{:normal {":" nil "SPC :" nil} :global {"M-x" nil}}').reason).toMatch(
      /last key for :m-x in :normal or :global/,
    );
  });
});

const COMMAND_ENV: CommandEnv = {
  keymap: KEYMAP,
  need: () => null,
  isRepeatable: () => false,
};

function offStep(stroke: string) {
  return step(globalOnlyEnv(COMMAND_ENV), IDLE, { stroke, repeat: false });
}

describe("with modal keys off", () => {
  it("reads :global alone", () => {
    expect(offStep("M-x")).toMatchObject({ consumed: true, effect: { command: "m-x" } });
    expect(offStep("M-RET")).toMatchObject({
      consumed: true,
      effect: { command: "workspace-switch" },
    });
  });

  it("leaves every other key to stock, Escape and the Normal and Insert chords included", () => {
    for (const stroke of ["x", ":", "SPC", "j", "ESC", "C-g", "C-[", "C-w", "C-c", "M-'", "s-n"]) {
      expect(offStep(stroke)).toEqual({ state: IDLE, consumed: false, effect: null });
    }
  });

  it("matches Option+X by its physical key, where macOS would type ≈", () => {
    const stroke = strokeFromEvent({
      key: "≈",
      code: "KeyX",
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(stroke).toBe("M-x");
    expect(offStep(stroke ?? "")).toMatchObject({ consumed: true, effect: { command: "m-x" } });
  });

  it("reads a longer global chord as a sequence", () => {
    const keymap = build('{:global {"M-g s" :settings}}');
    const off = globalOnlyEnv({ ...COMMAND_ENV, keymap });
    const first = step(off, IDLE, { stroke: "M-g", repeat: false });
    expect(first).toMatchObject({ consumed: true, effect: { kind: "pending" } });
    expect(step(off, first.state, { stroke: "s", repeat: false })).toMatchObject({
      consumed: true,
      effect: { command: "settings" },
    });
  });
});

describe("a browser page", () => {
  it("hands over the publishable global strokes, with :raw's when modal keys are on", () => {
    const on = webviewStrokes(effective(KEYMAP, ["raw", GLOBAL_MAP]), []);
    expect(on).toEqual(expect.arrayContaining(["C-\\", "M-x", "s-n"]));
    const off = webviewStrokes(effective(KEYMAP, [GLOBAL_MAP]), []);
    expect(off.sort()).toEqual(["M-RET", "M-x"]);
    // M-RET names a key a prefix cannot, so only M-x leaves the page.
    expect(off.map(prefixForStroke).filter(Boolean)).toEqual([
      expect.objectContaining({ code: "KeyX", alt: true }),
    ]);
  });
});

const commands = { label: (id: string) => `<${id}>` };
const everyCommand = { label: (id: string) => id, applies: () => true };

describe("help", () => {
  it("lists a Global section in the binding list, active here", () => {
    const sections = bindingSections({
      keymap: KEYMAP,
      place: { contexts: [], stack: ["insert", GLOBAL_MAP] },
      commands,
    });
    const global = sections.find((section) => section.map === GLOBAL_MAP);
    expect(global?.title).toMatch(/^Global/);
    expect(global?.activeHere).toBe(true);
    const rows = global?.groups.flatMap((group) => group.rows) ?? [];
    expect(rows.map((row) => row.keys)).toEqual([["M-x"], ["M-RET"]]);
  });

  it("describes a global key as coming from :global", () => {
    const described = describeKeyStep({
      keymap: KEYMAP,
      place: { contexts: [], stack: [GLOBAL_MAP] },
      normal: false,
      seq: ["M-RET"],
    });
    expect(described).toMatchObject({ kind: "bound", binding: { map: GLOBAL_MAP } });
  });

  it("gives the cheatsheet a Global card", () => {
    expect(globalCard(KEYMAP, commands)).toEqual({
      title: GLOBAL_CARD_TITLE,
      rows: [
        { keys: ["M-x"], text: "<m-x>" },
        { keys: ["M-RET"], text: "<workspace-switch>" },
      ],
    });
    expect(globalCard(build('{:global {"M-x" nil "M-RET" nil}}'), commands)).toBeNull();
  });

  it("tags a global chord in which-key", () => {
    const keymap = build('{:global {"M-g s" :settings}}');
    const map = effective(keymap, ["normal", GLOBAL_MAP]);
    const rows = continuations(map, ["M-g"], everyCommand);
    expect(rows).toEqual([
      { kind: "command", key: "s", label: "settings", command: "settings", global: true },
    ]);
  });
});
