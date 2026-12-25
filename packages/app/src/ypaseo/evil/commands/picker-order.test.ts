import { describe, expect, it } from "vitest";
import { freshMxHistory, loadMxHistory, recordMx, saveMxHistory, type MxStorage } from "./mx";
import {
  commandOrder,
  orderFinder,
  orderPicker,
  PICKER_HISTORY_KEYS,
  withVisits,
  type PickerItem,
} from "./picker-order";

function place(key: string, label: string, order: number, current = false): PickerItem {
  return { key, id: key, label, aliases: [], order, current };
}

/** Workspaces in sidebar order; "beta" is the one shown. */
const WORKSPACES: readonly PickerItem[] = [
  place("workspace:alpha", "Alpha fix login", 0),
  place("workspace:beta", "Beta release notes", 1, true),
  place("workspace:gamma", "Gamma login flow", 2),
  place("workspace:delta", "Delta docs", 3),
];

function keysOf(matches: readonly { item: PickerItem }[]): string[] {
  return matches.map((match) => match.item.key);
}

function memoryStorage(): MxStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe("orderPicker", () => {
  it("lists every entry in source order with nothing typed or chosen", () => {
    expect(keysOf(orderPicker(WORKSPACES, "", freshMxHistory()))).toEqual([
      "workspace:alpha",
      "workspace:beta",
      "workspace:gamma",
      "workspace:delta",
    ]);
  });

  it("puts the most recently chosen first, then the source order", () => {
    let history = recordMx(freshMxHistory(), "workspace:delta", "");
    history = recordMx(history, "workspace:gamma", "");
    expect(keysOf(orderPicker(WORKSPACES, "", history))).toEqual([
      "workspace:gamma",
      "workspace:delta",
      "workspace:alpha",
      "workspace:beta",
    ]);
  });

  it("never puts the current place first, even when it was chosen last", () => {
    const shownFirst = [place("a", "A", 0, true), place("b", "B", 1), place("c", "C", 2)];
    expect(keysOf(orderPicker(shownFirst, "", freshMxHistory()))).toEqual(["b", "a", "c"]);
    const history = recordMx(freshMxHistory(), "workspace:beta", "");
    const ordered = keysOf(orderPicker(WORKSPACES, "", history));
    expect(ordered[0]).not.toBe("workspace:beta");
    expect(ordered).toContain("workspace:beta");
  });

  it("matches two words in any order, highlighting both", () => {
    for (const query of ["login gamma", "gamma login"]) {
      const matches = orderPicker(WORKSPACES, query, freshMxHistory());
      expect(keysOf(matches)).toEqual(["workspace:gamma"]);
      expect(matches[0].highlights).toEqual([
        { start: 0, end: 5 },
        { start: 6, end: 11 },
      ]);
    }
  });

  it("ranks a better match before the source order when words are typed", () => {
    // "login" starts a word in both, so the sidebar order decides between them.
    const matches = orderPicker(WORKSPACES, "gam", freshMxHistory());
    expect(keysOf(matches)).toEqual(["workspace:gamma"]);
    const both = orderPicker(WORKSPACES, "login", freshMxHistory());
    expect(keysOf(both)).toEqual(["workspace:alpha", "workspace:gamma"]);
    const initials = orderPicker(WORKSPACES, "glf", freshMxHistory());
    expect(keysOf(initials)).toEqual(["workspace:gamma"]);
  });
});

describe("withVisits", () => {
  it("puts the places visited first, most recent first, the current one not first", () => {
    // beta is shown (it leads the visits), delta came before it, then gamma; alpha was picked.
    const visited = ["workspace:beta", "workspace:delta", "workspace:gamma"];
    const picked = recordMx(freshMxHistory(), "workspace:alpha", "");
    expect(keysOf(orderPicker(WORKSPACES, "", withVisits(picked, visited)))).toEqual([
      "workspace:delta",
      "workspace:gamma",
      "workspace:alpha",
      "workspace:beta",
    ]);
  });

  it("leaves the history alone with no visits", () => {
    const picked = recordMx(freshMxHistory(), "workspace:alpha", "");
    expect(withVisits(picked, [])).toBe(picked);
  });
});

describe("commandOrder", () => {
  it("numbers commands after the places: most often run, then shorter, then A to Z", () => {
    let history = freshMxHistory();
    history = recordMx(history, "tab-close", "");
    history = recordMx(history, "tab-close", "");
    history = recordMx(history, "split", "");
    const order = commandOrder(
      [
        { key: "theme", label: "Next theme" },
        { key: "split", label: "Split right" },
        { key: "tab-close", label: "Close the tab" },
        { key: "home", label: "Home" },
      ],
      history,
      10,
    );
    expect([...order.entries()].sort((a, b) => a[1] - b[1]).map(([key]) => key)).toEqual([
      "tab-close",
      "split",
      "home",
      "theme",
    ]);
    expect(order.get("tab-close")).toBe(10);
  });
});

describe("picker histories", () => {
  it("keeps each picker's choices under its own key, apart from M-x", () => {
    const storage = memoryStorage();
    saveMxHistory(
      recordMx(freshMxHistory(), "workspace:gamma", "gam"),
      storage,
      "ypaseo.evil.workspace",
    );
    expect(loadMxHistory(storage, PICKER_HISTORY_KEYS.workspace).recent).toEqual([
      "workspace:gamma",
    ]);
    expect(loadMxHistory(storage, PICKER_HISTORY_KEYS.find).recent).toEqual([]);
    expect(loadMxHistory(storage).recent).toEqual([]);
    const keys = Object.values(PICKER_HISTORY_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of Object.values(PICKER_HISTORY_KEYS)) {
      expect(key.startsWith("ypaseo.evil.")).toBe(true);
    }
  });
});

describe("orderFinder", () => {
  /** The finder's list: the workspaces, a tab, an agent, then two commands. */
  const FOUND: readonly PickerItem[] = [
    ...WORKSPACES,
    place("tab:one", "Login notes", 4),
    place("agent:host:a", "Review the login flow", 5),
    place("settings-open", "Open settings", 6),
    place("theme-cycle", "Cycle the theme", 7),
  ];
  /** The workspace picker's recency: delta and alpha visited, then gamma picked there. */
  const RANKED = ["workspace:delta", "workspace:alpha", "workspace:gamma"];

  function workspacesOf(matches: readonly { item: PickerItem }[]): string[] {
    return keysOf(matches).filter((key) => key.startsWith("workspace:"));
  }

  it("lists the recent workspaces first, then what was chosen here, then the source order", () => {
    const history = recordMx(freshMxHistory(), "theme-cycle", "");
    expect(keysOf(orderFinder(FOUND, "", history, RANKED))).toEqual([
      "workspace:delta",
      "workspace:alpha",
      "workspace:gamma",
      "theme-cycle",
      "workspace:beta",
      "tab:one",
      "agent:host:a",
      "settings-open",
    ]);
  });

  it("keeps the workspaces in the workspace picker's order, with and without words", () => {
    const visits = ["workspace:delta", "workspace:alpha"];
    let picks = recordMx(freshMxHistory(), "workspace:gamma", "");
    picks = recordMx(picks, "workspace:alpha", "");
    const ranked = withVisits(picks, visits);
    const finder = recordMx(recordMx(freshMxHistory(), "workspace:beta", ""), "tab:one", "");
    for (const query of ["", "login", "a"]) {
      expect(workspacesOf(orderFinder(FOUND, query, finder, ranked.recent))).toEqual(
        keysOf(orderPicker(WORKSPACES, query, ranked)),
      );
    }
  });

  it("does not let a workspace chosen in the finder jump the workspace picker's order", () => {
    const finder = recordMx(freshMxHistory(), "workspace:gamma", "");
    expect(workspacesOf(orderFinder(FOUND, "", finder, ["workspace:delta"]))).toEqual([
      "workspace:delta",
      "workspace:alpha",
      "workspace:beta",
      "workspace:gamma",
    ]);
  });

  it("never lists the current workspace first among the workspaces", () => {
    const shownFirst = [
      place("workspace:a", "A", 0, true),
      place("workspace:b", "B", 1),
      place("settings-open", "Open settings", 2),
    ];
    const history = recordMx(freshMxHistory(), "settings-open", "");
    expect(keysOf(orderFinder(shownFirst, "", history, []))).toEqual([
      "settings-open",
      "workspace:b",
      "workspace:a",
    ]);
    expect(keysOf(orderPicker(shownFirst.slice(0, 2), "", freshMxHistory()))).toEqual([
      "workspace:b",
      "workspace:a",
    ]);
  });
});
