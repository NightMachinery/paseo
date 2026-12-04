import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildEvilKeymap, getEvilRuntime, setEvilKeymap } from "../engine/runtime.web";
import type { MapName } from "./keyfile";
import { readKeyFile } from "./keyfile";
import {
  createUserKeysLoader,
  describeUserKeysProblem,
  findUserKeyProblems,
  hideUserKeysBanner,
  INITIAL_USER_KEYS_STATE,
  isUserKeysBannerShown,
  USER_KEYS_TEXT,
  useUserKeysStore,
  type UserKeymapSource,
} from "./user-keys";

const PATH = "/home/example/.config/ypaseo/keys.edn";

interface FakeSource extends UserKeymapSource {
  text: string | null;
  failure: Error | null;
  change(): void;
  listeners: number;
}

function fakeSource(text: string | null): FakeSource {
  const callbacks = new Set<() => void>();
  const source: FakeSource = {
    available: true,
    text,
    failure: null,
    listeners: 0,
    async read() {
      if (source.failure) throw source.failure;
      return source.text === null ? null : { path: PATH, text: source.text };
    },
    onChange(callback) {
      callbacks.add(callback);
      source.listeners = callbacks.size;
      return () => {
        callbacks.delete(callback);
        source.listeners = callbacks.size;
      };
    },
    async open() {},
    change() {
      for (const callback of callbacks) callback();
    },
  };
  return source;
}

function harness(text: string | null) {
  const source = fakeSource(text);
  const feedback: string[] = [];
  let cancels = 0;
  const loader = createUserKeysLoader({
    source,
    build: buildEvilKeymap,
    commit: setEvilKeymap,
    cancelPending: () => {
      cancels += 1;
    },
    feedback: (line) => feedback.push(line),
  });
  return {
    source,
    loader,
    feedback,
    get cancels() {
      return cancels;
    },
  };
}

function commandAt(map: MapName, chord: string): string | null {
  return getEvilRuntime().keymap.maps.get(map)?.binds.get(chord)?.command ?? null;
}

function problemLines(): string[] {
  return useUserKeysStore.getState().problems.map(describeUserKeysProblem);
}

/** Lets the change callbacks' reads settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

const GOOD = `{:normal {"SPC w d" :pane-close
          "g s"     nil}
 :chat   {"C-e" :scroll-down}
 :agent  {"s" :pane-close}}
`;

const BROKEN = `{:normal {"SPC w d" :pane-close
          "SPC b k" :no-such-command
          "g x"     :also-missing}
 :chat   {"C-e" :scroll-down
          "C-q" :not-a-command}}
`;

beforeEach(() => {
  useUserKeysStore.setState(INITIAL_USER_KEYS_STATE);
  setEvilKeymap(buildEvilKeymap(null));
});

afterEach(() => {
  setEvilKeymap(buildEvilKeymap(null));
});

describe("the user keymap loader", () => {
  it("applies a clean file on start without announcing it", async () => {
    const h = harness(GOOD);
    expect(commandAt("normal", "g s")).toBe("settings");
    const stop = h.loader.start();
    await settle();
    expect(commandAt("normal", "SPC w d")).toBe("pane-close");
    expect(useUserKeysStore.getState()).toMatchObject({ path: PATH, problems: [] });
    expect(h.feedback).toEqual([]);
    stop();
    expect(h.source.listeners).toBe(0);
  });

  it("removes an entry with nil and overrides region and context maps", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    expect(commandAt("normal", "g s")).toBeNull();
    expect(commandAt("normal", "g h")).toBe("home");
    expect(commandAt("chat", "C-e")).toBe("scroll-down");
    expect(commandAt("agent", "s")).toBe("pane-close");
    expect(commandAt("agent", "r")).toBe("tab-reload");
  });

  it("keeps the previous keymap when the file breaks, and lists every problem with its line", async () => {
    const h = harness(GOOD);
    h.loader.start();
    await settle();
    const cancelsBefore = h.cancels;

    h.source.text = BROKEN;
    h.source.change();
    await settle();
    expect(commandAt("normal", "g s")).toBeNull();
    expect(commandAt("agent", "s")).toBe("pane-close");
    expect(problemLines()).toEqual([
      'line 2 (:normal "SPC b k"): no command :no-such-command; SPC h f lists the commands',
      'line 3 (:normal "g x"): no command :also-missing; SPC h f lists the commands',
      'line 5 (:chat "C-q"): no command :not-a-command; SPC h f lists the commands',
    ]);
    expect(isUserKeysBannerShown(useUserKeysStore.getState())).toBe(true);
    expect(h.cancels).toBe(cancelsBefore);
    expect(h.feedback).toEqual([]);
  });

  it("clears the problems and says so when the file is fixed", async () => {
    const h = harness(BROKEN);
    h.loader.start();
    await settle();
    expect(commandAt("normal", "SPC w d")).toBeNull();
    expect(useUserKeysStore.getState().problems).toHaveLength(3);

    h.source.text = GOOD;
    h.source.change();
    await settle();
    expect(useUserKeysStore.getState().problems).toEqual([]);
    expect(commandAt("normal", "SPC w d")).toBe("pane-close");
    expect(h.feedback).toEqual([USER_KEYS_TEXT.reloaded]);
  });

  it("cancels a pending prefix or count only when the keymap changes", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    expect(h.cancels).toBe(1);
    await h.loader.reload();
    expect(h.cancels).toBe(1);
    h.source.text = `{:normal {"SPC w d" :pane-close}}`;
    await h.loader.reload();
    expect(h.cancels).toBe(2);
    h.source.text = BROKEN;
    await h.loader.reload();
    expect(h.cancels).toBe(2);
  });

  it("announces an explicit reload even when nothing changed", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    await h.loader.reload({ announce: true });
    expect(h.feedback).toEqual([USER_KEYS_TEXT.reloaded]);
  });

  it("bumps the keymap version for views that show keys", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    expect(useUserKeysStore.getState().keymapVersion).toBe(1);
    await h.loader.reload();
    expect(useUserKeysStore.getState().keymapVersion).toBe(1);
  });

  it("hides the banner until the next read still finds problems", async () => {
    const h = harness(BROKEN);
    await h.loader.reload();
    expect(hideUserKeysBanner()).toBe(true);
    expect(isUserKeysBannerShown(useUserKeysStore.getState())).toBe(false);
    expect(hideUserKeysBanner()).toBe(false);
    h.source.change();
    await h.loader.reload();
    expect(isUserKeysBannerShown(useUserKeysStore.getState())).toBe(true);
  });

  it("shows a read failure without touching the keymap", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    h.source.failure = new Error(
      "Error invoking remote method 'paseo:invoke': Error: EISDIR: illegal operation on a directory",
    );
    await h.loader.reload();
    expect(problemLines()).toEqual([
      `${USER_KEYS_TEXT.readFailed}: EISDIR: illegal operation on a directory`,
    ]);
    expect(commandAt("normal", "SPC w d")).toBe("pane-close");
  });

  it("asks for a newer desktop app when the read command is unknown", async () => {
    const h = harness(GOOD);
    h.source.failure = new Error(
      "Error invoking remote method 'paseo:invoke': Error: Unknown desktop command: ypaseo_evil_keymap_read",
    );
    await h.loader.reload();
    expect(problemLines()).toEqual([USER_KEYS_TEXT.outdatedDesktop]);
  });

  it("goes back to the built-in keys when the source has no file", async () => {
    const h = harness(GOOD);
    await h.loader.reload();
    h.source.text = null;
    await h.loader.reload({ announce: true });
    expect(commandAt("normal", "g s")).toBe("settings");
    expect(useUserKeysStore.getState().path).toBeNull();
    expect(h.feedback).toEqual([USER_KEYS_TEXT.builtIn]);
  });

  it("applies only the latest of overlapping reads", async () => {
    const h = harness(GOOD);
    const first = h.loader.reload();
    h.source.text = `{:normal {"SPC b k" :tab-close}}`;
    const second = h.loader.reload();
    await Promise.all([first, second]);
    expect(commandAt("normal", "SPC b k")).toBe("tab-close");
    expect(commandAt("normal", "SPC w d")).toBeNull();
  });

  it("reports an opening failure on the status line", async () => {
    const h = harness(GOOD);
    h.source.open = async () => {
      throw new Error("no editor");
    };
    await h.loader.open();
    expect(h.feedback).toEqual([`${USER_KEYS_TEXT.openFailed}: no editor`]);
  });
});

describe("findUserKeyProblems", () => {
  function check(text: string): void {
    buildEvilKeymap(readKeyFile(text));
  }

  it("finds nothing in a clean file", () => {
    expect(findUserKeyProblems(GOOD, check)).toEqual([]);
  });

  it("reports a syntax error once", () => {
    const problems = findUserKeyProblems('{:normal {"g s" nil}\n', check);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.reason).toMatch(/not valid EDN/);
  });

  it("collects chord, value and map problems on separate lines", () => {
    const text = `{:normal {"SPC w d" :pane-close
          "a b c d e" :pane-close
          "g y"     42}
 :nowhere {"a" :pane-close}}
`;
    const problems = findUserKeyProblems(text, check);
    expect(problems.map((p) => [p.line, p.map, p.chord])).toEqual([
      [2, "normal", "a b c d e"],
      [3, "normal", "g y"],
      [4, "nowhere", null],
    ]);
  });

  it("stops rather than guess when an entry cannot be taken out", () => {
    const text = `{:normal
 {"g z"
  :missing}}
`;
    expect(findUserKeyProblems(text, check)).toHaveLength(1);
  });

  it("lists problems in file order", () => {
    const text = `{:normal {"SPC w d" :missing
          "a b c d e" :pane-close}}
`;
    expect(findUserKeyProblems(text, check).map((p) => p.line)).toEqual([1, 2]);
  });

  it("caps the number of problems", () => {
    const lines = Array.from({ length: 15 }, (_, i) => `  "SPC z ${i}" :missing-${i}`);
    const text = `{:normal {\n${lines.join("\n")}}}\n`;
    expect(findUserKeyProblems(text, check)).toHaveLength(10);
  });

  it("finds the line of a problem the keymap reported without one", () => {
    const text = `{:normal {"SPC w d" :pane-close
          "SPC z"   "zed"}}
`;
    const problems = findUserKeyProblems(text, check);
    expect(problems.map((p) => [p.line, p.chord])).toEqual([[2, "SPC z"]]);
  });
});
