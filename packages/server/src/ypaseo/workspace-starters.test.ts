import { realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanTitle, createWorkspaceStarters } from "./workspace-starters.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

let directory: string;
let warnings: string[];

beforeEach(async () => {
  directory = await createTempDir("starters-", { cleanup: "manual" });
  warnings = [];
});
afterEach(() => removeTempDir(directory));

const save = (name: string, content: unknown) =>
  writeFile(join(directory, name), typeof content === "string" ? content : JSON.stringify(content));
const create = (timeout?: number) =>
  createWorkspaceStarters({ directory, timeout, warn: (_, problem) => warnings.push(problem) });
const lister = (timeout?: number) => create(timeout).list;
/** A command that runs this JavaScript. */
const node = (script: string) => [process.execPath, "-e", script];

describe("workspace starters", () => {
  it("lists nothing without the directory", async () => {
    await removeTempDir(directory);
    expect(await lister()()).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("lays an item's agent settings over the shared ones", async () => {
    await save("notes.json", {
      title: "Notes",
      icon: "languages",
      future: true,
      agent: { provider: "codex", model: "a", chatDisplay: "full" },
      items: [
        { title: "One", cwd: "~/one", agent: { model: "b" }, prompt: "Go" },
        { title: "Two", cwd: "/two" },
      ],
    });
    expect(await lister()()).toEqual([
      {
        id: "notes",
        title: "Notes",
        icon: "languages",
        error: null,
        items: [
          {
            title: "One",
            cwd: join(homedir(), "one"),
            prompt: "Go",
            agent: { provider: "codex", model: "b", chatDisplay: "full" },
          },
          {
            title: "Two",
            cwd: "/two",
            agent: { provider: "codex", model: "a", chatDisplay: "full" },
          },
        ],
      },
    ]);
  });

  it("asks the command for the items each time, in the home directory", async () => {
    await save("live.json", {
      title: "Live",
      command: node(
        "console.log(JSON.stringify({items:[{title:String(process.pid),cwd:process.cwd()}]}))",
      ),
    });
    const list = lister();
    const [[first], [second]] = [await list(), await list()];
    expect(first?.items[0]?.cwd).toBe(await realpath(homedir()));
    expect(first?.items[0]?.title).not.toBe(second?.items[0]?.title);
  });

  it("shares one run among requests at the same time", async () => {
    await save("live.json", {
      title: "Live",
      command: node("console.log(JSON.stringify({items:[{title:String(process.pid),cwd:'/'}]}))"),
    });
    const list = lister();
    const [first, second] = await Promise.all([list(), list()]);
    expect(first).toEqual(second);
  });

  it.each([
    ["the last line it wrote", "console.error('a\\nno library');process.exit(1)", "no library"],
    ["its exit code", "process.exit(3)", "The command ended with code 3"],
    ["bad output", "console.log('hi')", "The command did not print JSON"],
    ["too much output", "console.log('x'.repeat(2e6))", "The command printed more than 1 MB"],
  ])("keeps the row of a failed command and says %s", async (_, script, error) => {
    await save("bad.json", { title: "Bad", command: node(script) });
    const list = lister();
    expect(await list()).toMatchObject([{ title: "Bad", items: [], error }]);
    await list();
    expect(warnings).toEqual([error]);
  });

  it("gives up on a slow command", async () => {
    await save("slow.json", { title: "Slow", command: node("setTimeout(()=>{},60000)") });
    expect(await lister(300)()).toMatchObject([
      { error: "The command took longer than 0.3 seconds" },
    ]);
  });

  it("skips a broken file, logs it once and keeps the others", async () => {
    await save("a-broken.json", "{");
    await save("b-both.json", { title: "Both", items: [], command: ["/bin/ls"] });
    await save("c-relative.json", { title: "Relative", items: [{ title: "x", cwd: "x" }] });
    await save("d-good.json", { title: "Good", items: [] });
    await save("readme.md", "not a starter");
    const list = lister();
    expect((await list()).map(({ id }) => id)).toEqual(["d-good"]);
    await list();
    expect(warnings).toHaveLength(3);
    expect(warnings).toContainEqual(expect.stringContaining("must be absolute or start with ~/"));
  });

  it("finds the item a chat was started from", async () => {
    await save("notes.json", {
      title: "Notes",
      items: [
        { title: "No message", cwd: "~/one" },
        { title: "Old\u202e house\n", cwd: "~/one/", prompt: "Go on " },
      ],
    });
    const { findItem } = create();
    const cwd = join(homedir(), "one");
    const found = { starter: "notes", title: "Old house" };
    expect(await findItem({ cwd, prompt: "Go on" })).toEqual(found);
    expect(await findItem({ cwd: "~/one", prompt: " Go on" })).toEqual(found);
    expect(await findItem({ cwd, prompt: "My own words" })).toBeNull();
    expect(await findItem({ cwd, prompt: "" })).toBeNull();
    expect(await findItem({ cwd: homedir(), prompt: "Go on" })).toBeNull();
  });

  it("looks in the list it handed out last, without asking the command again", async () => {
    await save("live.json", {
      title: "Live",
      command: node(
        "console.log(JSON.stringify({items:[{title:String(process.pid),cwd:'/',prompt:'Go'}]}))",
      ),
    });
    const { list, findItem } = create();
    const shown = (await list())[0]?.items[0]?.title;
    expect(await findItem({ cwd: "/", prompt: "Go" })).toEqual({ starter: "live", title: shown });
  });

  it("asks the program for the name of a chat", async () => {
    await save("a.json", {
      title: "A",
      items: [],
      workspaceTitleCommand: node("console.log('\\n  '+process.argv[1]+'\\u0007 \\nmore')"),
    });
    await save("quiet.json", { title: "Q", items: [], workspaceTitleCommand: node("") });
    await save("none.json", { title: "N", items: [] });
    const { askTitle } = create();
    expect(await askTitle("a", "chat-1")).toBe("chat-1");
    expect(await askTitle("quiet", "chat-1")).toBeNull();
    expect(await askTitle("none", "chat-1")).toBeNull();
    expect(await askTitle("gone", "chat-1")).toBeNull();
    expect(warnings).toEqual([]);
  });

  it("has no name when the program fails or hangs, and logs that once", async () => {
    const fail = node("console.log('Half');process.exit(3)");
    await save("bad.json", { title: "B", items: [], workspaceTitleCommand: fail });
    const slow = node("console.log('Half');setTimeout(()=>{},60000)");
    await save("slow.json", { title: "S", items: [], workspaceTitleCommand: slow });
    const { askTitle, list } = create(500);
    for (const _ of [1, 2]) {
      expect(await askTitle("bad", "chat-1")).toBeNull();
      expect(await askTitle("slow", "chat-1")).toBeNull();
      // Reading the file well does not make the same problem news.
      await list();
    }
    expect(warnings).toEqual([
      "The command ended with code 3",
      "The command took longer than 0.5 seconds",
    ]);
  });
});

describe("cleanTitle", () => {
  it.each([
    ["  Old   house \nsecond", "Old house"],
    ["\u001b[31mRed\u0000", "[31mRed"],
    ["a\u2066b\u2028c", "a b"],
    ["Größe 👩‍🚀", "Größe 👩‍🚀"],
    [" \n\t\u0007", null],
    ["x".repeat(300), "x".repeat(200)],
    [`${"x".repeat(199)}😀`, "x".repeat(199)],
  ])("%j", (text, title) => {
    expect(cleanTitle(text)).toBe(title);
  });
});
