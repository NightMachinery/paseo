import { describe, expect, it } from "vitest";
import {
  freshMxHistory,
  loadMxHistory,
  matchMx,
  MX_HISTORY_KEY,
  MX_RECENT,
  orderMx,
  recordMx,
  saveMxHistory,
  stepMxInput,
  type MxItem,
  type MxStorage,
} from "./mx";

function item(id: string, label: string, aliases: readonly string[] = []): MxItem {
  return { key: id, id, label, aliases };
}

const ITEMS: readonly MxItem[] = [
  item("pane-split-right", "Split right"),
  item("pane-split-down", "Split down"),
  item("tab-close", "Close the tab", ["kill buffer"]),
  item("tab-reload", "Reload the tab"),
  item("theme-cycle", "Next theme"),
  item("workspace-archive-undo", "Undo the archive"),
];

function keysOf(items: readonly { item: MxItem }[]): string[] {
  return items.map((match) => match.item.key);
}

function memoryStorage(): MxStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("orderless matching", () => {
  it("matches every word in any order", () => {
    expect(keysOf(orderMx(ITEMS, "right split", freshMxHistory()))).toEqual(["pane-split-right"]);
    expect(keysOf(orderMx(ITEMS, "tab the", freshMxHistory()))).toEqual([
      "tab-close",
      "tab-reload",
    ]);
  });

  it("matches ids and aliases, without highlighting the label", () => {
    const byAlias = matchMx(ITEMS[2], "kill");
    expect(byAlias?.highlights).toEqual([]);
    expect(keysOf(orderMx(ITEMS, "buffer", freshMxHistory()))).toEqual(["tab-close"]);
    expect(keysOf(orderMx(ITEMS, "theme-cycle", freshMxHistory()))).toEqual(["theme-cycle"]);
  });

  it("matches initials and highlights the initial letters", () => {
    const match = matchMx(ITEMS[3], "rtt");
    expect(match?.highlights).toEqual([
      { start: 0, end: 1 },
      { start: 7, end: 8 },
      { start: 11, end: 12 },
    ]);
  });

  it("reads a word as a regular expression, and as plain text when it is not one", () => {
    expect(keysOf(orderMx(ITEMS, "^split", freshMxHistory()))).toEqual([
      "pane-split-down",
      "pane-split-right",
    ]);
    expect(keysOf(orderMx(ITEMS, "(", freshMxHistory()))).toEqual([]);
  });

  it("highlights each matched word in the label, merged", () => {
    expect(matchMx(ITEMS[0], "split ri")?.highlights).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 8 },
    ]);
    expect(matchMx(ITEMS[0], "spl lit")?.highlights).toEqual([{ start: 0, end: 5 }]);
  });

  it("ranks a match at the start of the label above one inside it", () => {
    const items = [item("pane-up", "Pane up"), item("up-the-pane", "Up the pane")];
    expect(keysOf(orderMx(items, "up", freshMxHistory()))).toEqual(["up-the-pane", "pane-up"]);
  });
});

describe("amx ordering", () => {
  it("lists the most recent first with an empty query, then by use, then shorter labels", () => {
    let history = freshMxHistory();
    history = recordMx(history, "tab-close", "");
    history = recordMx(history, "tab-close", "");
    history = recordMx(history, "theme-cycle", "");
    const order = keysOf(orderMx(ITEMS, "", history));
    expect(order.slice(0, 2)).toEqual(["theme-cycle", "tab-close"]);
    // Never run: shorter labels first, then A to Z.
    expect(order.slice(2)).toEqual([
      "pane-split-down",
      "pane-split-right",
      "tab-reload",
      "workspace-archive-undo",
    ]);
  });

  it("orders by count past the recent ones, and recency beats frequency", () => {
    let history = freshMxHistory();
    for (let i = 0; i < 3; i++) history = recordMx(history, "tab-reload", "");
    history = recordMx(history, "pane-split-down", "");
    for (let i = 0; i < MX_RECENT; i++) history = recordMx(history, `other-${i}`, "");
    expect(history.recent).toHaveLength(MX_RECENT);
    // Both fell out of the recent list: the one run three times leads.
    expect(keysOf(orderMx(ITEMS, "", history)).slice(0, 2)).toEqual([
      "tab-reload",
      "pane-split-down",
    ]);
    // Run once more, pane-split-down is recent again and leads despite fewer runs.
    history = recordMx(history, "pane-split-down", "");
    expect(keysOf(orderMx(ITEMS, "", history)).slice(0, 2)).toEqual([
      "pane-split-down",
      "tab-reload",
    ]);
  });

  it("puts history ahead of match quality when words are typed", () => {
    let history = freshMxHistory();
    history = recordMx(history, "tab-reload", "");
    expect(keysOf(orderMx(ITEMS, "tab", history))).toEqual(["tab-reload", "tab-close"]);
  });
});

describe("the input history", () => {
  it("keeps what was typed before a pick, newest first, without repeats", () => {
    let history = freshMxHistory();
    history = recordMx(history, "a", "first");
    history = recordMx(history, "b", "second");
    history = recordMx(history, "a", " first ");
    history = recordMx(history, "a", "   ");
    expect(history.inputs).toEqual(["first", "second"]);
  });

  it("steps back with M-p, stops at the oldest, and returns to the draft with M-n", () => {
    const inputs = ["first", "second"];
    let at = stepMxInput({ inputs, at: -1, by: 1, draft: "dra" });
    expect(at).toEqual({ at: 0, text: "first" });
    at = stepMxInput({ inputs, at: at.at, by: 1, draft: "dra" });
    at = stepMxInput({ inputs, at: at.at, by: 1, draft: "dra" });
    expect(at).toEqual({ at: 1, text: "second" });
    at = stepMxInput({ inputs, at: at.at, by: -1, draft: "dra" });
    at = stepMxInput({ inputs, at: at.at, by: -1, draft: "dra" });
    expect(at).toEqual({ at: -1, text: "dra" });
  });

  it("round-trips through storage and survives damage", () => {
    const storage = memoryStorage();
    expect(loadMxHistory(storage)).toEqual(freshMxHistory());
    const history = recordMx(freshMxHistory(), "tab-close", "close");
    saveMxHistory(history, storage);
    expect(loadMxHistory(storage)).toEqual(history);
    storage.map.set(MX_HISTORY_KEY, "{broken");
    expect(loadMxHistory(storage)).toEqual(freshMxHistory());
    storage.map.set(MX_HISTORY_KEY, JSON.stringify({ recent: [1], counts: {}, inputs: [] }));
    expect(loadMxHistory(storage)).toEqual(freshMxHistory());
    expect(loadMxHistory(null)).toEqual(freshMxHistory());
  });
});
