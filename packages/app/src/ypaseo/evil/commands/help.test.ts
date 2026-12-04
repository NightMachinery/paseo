import { describe, expect, it } from "vitest";
import { buildKeymap, type Keymap } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";
import {
  bindingSections,
  cheatsheetNow,
  commandKeys,
  describeKeyStep,
  filterSections,
  sectionOrder,
  type BindingSection,
  type CheatsheetCard,
  type HelpPlace,
} from "./help";

const COMMANDS = new Set([
  "m-x",
  "escape",
  "tab-close",
  "tab-next",
  "scroll-down",
  "agent-stop",
  "cheatsheet",
  "workspace-1",
  "workspace-2",
  "workspace-3",
]);

const BASE = `{:localleader ["," "SPC m"]
 :normal {"M-x" :m-x "ESC" :escape "SPC b" "tab" "SPC b d" :tab-close "g t" :tab-next
          "SPC b n" :tab-next "?" :cheatsheet
          "SPC 1" :workspace-1 "SPC 2" :workspace-2 "SPC 3" :workspace-3}
 :chat {"j" :scroll-down}
 :insert {"M-x" :m-x}
 :raw {"C-\\\\ C-n" :escape}
 :agent {"s" :agent-stop}}`;

function build(user: string | null): Keymap {
  return buildKeymap({
    base: readKeyFile(BASE),
    user: user === null ? null : readKeyFile(user),
    commands: COMMANDS,
  });
}

function commandsIn(sections: readonly BindingSection[]): string[] {
  const out: string[] = [];
  for (const section of sections) {
    for (const group of section.groups) {
      out.push(...group.rows.map((row) => row.command));
    }
  }
  return out;
}

const IN_CHAT: HelpPlace = { contexts: ["agent"], stack: ["chat", "normal"] };
const NO_CONTEXT: HelpPlace = { contexts: [], stack: ["page", "normal"] };
const LABELS = { label: (id: string) => `Label of ${id}` };

function describe_(place: HelpPlace, keys: string, keymap = build(null)) {
  return describeKeyStep({ keymap, place, normal: true, seq: keys.split(" ") });
}

describe("describe key", () => {
  it("waits through a prefix, then names the binding without running anything", () => {
    expect(describe_(IN_CHAT, "SPC")).toEqual({ kind: "more" });
    expect(describe_(IN_CHAT, "SPC b")).toEqual({ kind: "more" });
    const step = describe_(IN_CHAT, "SPC b d");
    expect(step.kind === "bound" && step.binding.command).toBe("tab-close");
  });

  it("reads the localleader and the context map behind it", () => {
    expect(describe_(IN_CHAT, ",")).toEqual({ kind: "more" });
    const local = describe_(IN_CHAT, ", s");
    expect(local.kind === "bound" && local.binding).toMatchObject({
      command: "agent-stop",
      map: "agent",
    });
    const viaSpace = describe_(IN_CHAT, "SPC m s");
    expect(viaSpace.kind === "bound" && viaSpace.binding.command).toBe("agent-stop");
  });

  it("says when there are no local keys, or the sequence is undefined", () => {
    expect(describe_(NO_CONTEXT, ",")).toEqual({
      kind: "unbound",
      reason: ",: no local keys here",
    });
    expect(describe_(NO_CONTEXT, "SPC m")).toEqual({
      kind: "unbound",
      reason: "SPC m: no local keys here",
    });
    expect(describe_(IN_CHAT, ", z")).toEqual({ kind: "unbound", reason: ", z is undefined here" });
    expect(describe_(IN_CHAT, "SPC b q")).toEqual({
      kind: "unbound",
      reason: "SPC b q is undefined here",
    });
    expect(describe_(IN_CHAT, "5")).toEqual({ kind: "unbound", reason: "5 starts a count" });
  });

  it("uses the region map of the place, and only its mode's map outside Normal", () => {
    const step = describe_(IN_CHAT, "j");
    expect(step.kind === "bound" && step.binding.map).toBe("chat");
    expect(describe_(NO_CONTEXT, "j").kind).toBe("unbound");
    const insert = describeKeyStep({
      keymap: build(null),
      place: { contexts: [], stack: ["insert"] },
      normal: false,
      seq: [","],
    });
    expect(insert.kind).toBe("unbound");
  });

  it("follows the user's file", () => {
    const keymap = build('{:normal {"SPC b d" nil "SPC b k" :tab-close}}');
    expect(describe_(IN_CHAT, "SPC b d", keymap).kind).toBe("unbound");
    const step = describe_(IN_CHAT, "SPC b k", keymap);
    expect(step.kind === "bound" && step.binding.command).toBe("tab-close");
  });
});

describe("the cheatsheet", () => {
  const cards: CheatsheetCard[] = [
    {
      title: "Tabs",
      entries: [
        { kind: "commands", commands: ["tab-close"], text: "Close" },
        { kind: "commands", commands: ["tab-next", "scroll-down"], text: "Next / down" },
        { kind: "localleader", text: "Local keys" },
      ],
    },
    { title: "Empty", entries: [{ kind: "commands", commands: ["agent-new"], text: "x" }] },
  ];

  it("looks keys up in the effective map", () => {
    expect(cheatsheetNow(build(null), cards)).toEqual([
      {
        title: "Tabs",
        rows: [
          { keys: ["SPC b d"], text: "Close" },
          { keys: ["g t", "j"], text: "Next / down" },
          { keys: [",", "SPC m"], text: "Local keys" },
        ],
      },
    ]);
  });

  it("shows a remapped key and drops a row whose command lost its key", () => {
    const keymap = build('{:normal {"SPC b d" nil "SPC b x" :tab-close} :chat {"j" nil}}');
    expect(cheatsheetNow(keymap, cards)).toEqual([
      {
        title: "Tabs",
        rows: [
          { keys: ["SPC b x"], text: "Close" },
          { keys: [",", "SPC m"], text: "Local keys" },
        ],
      },
    ]);
  });
});

describe("the binding list", () => {
  it("puts the maps consulted here first, then the rest", () => {
    expect(sectionOrder(IN_CHAT).slice(0, 4)).toEqual(["agent", "chat", "normal", "dialog"]);
  });

  it("groups by prefix, one row per command, folds numbered runs and marks the user's file", () => {
    const keymap = build('{:normal\n {"g t" nil\n  "SPC b x" :tab-close}}');
    const sections = bindingSections({ keymap, place: IN_CHAT, commands: LABELS });
    expect(sections.map((section) => section.map)).toEqual([
      "agent",
      "chat",
      "normal",
      "insert",
      "raw",
    ]);
    const normal = sections[2];
    expect(normal.activeHere).toBe(true);
    expect(normal.groups.map((group) => group.title)).toEqual(["SPC", "SPC b · tab", "Other keys"]);
    expect(normal.groups[0].rows).toEqual([
      {
        command: "workspace-N",
        label: "Label of workspace-N",
        keys: ["SPC 1..3"],
        source: { kind: "built-in" },
      },
    ]);
    const tabRows = normal.groups[1].rows;
    expect(tabRows.find((row) => row.command === "tab-close")).toEqual({
      command: "tab-close",
      label: "Label of tab-close",
      keys: ["SPC b d", "SPC b x"],
      source: { kind: "user", line: 3, replaced: null },
    });
    expect(tabRows.find((row) => row.command === "tab-next")?.keys).toEqual(["SPC b n"]);
    expect(normal.removed).toEqual([
      { chord: "g t", command: "tab-next", label: "Label of tab-next", line: 2 },
    ]);
    expect(sections[0].groups[0].rows[0].keys).toEqual([", s"]);
  });

  it("filters by key, label or id, every word", () => {
    const sections = bindingSections({ keymap: build(null), place: IN_CHAT, commands: LABELS });
    expect(commandsIn(filterSections(sections, "SPC b d"))).toEqual(["tab-close"]);
    const byId = filterSections(sections, "agent-stop");
    expect(byId.map((section) => section.map)).toEqual(["agent"]);
    expect(filterSections(sections, "nothing like this")).toEqual([]);
  });
});

describe("describe command", () => {
  it("lists every key with where it works, shortest first", () => {
    const keys = commandKeys(build(null), "tab-next");
    expect(keys.map((entry) => entry.keys)).toEqual(["g t", "SPC b n"]);
    expect(commandKeys(build(null), "agent-stop")).toEqual([
      {
        keys: ", s",
        map: "agent",
        place: "after the localleader, with an agent tab focused",
      },
      {
        keys: "SPC m s",
        map: "agent",
        place: "after the localleader, with an agent tab focused",
      },
    ]);
  });
});
