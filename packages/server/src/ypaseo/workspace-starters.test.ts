import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWorkspaceStarters } from "./workspace-starters.js";

let directory: string;
let warnings: string[];

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "starters-"));
  warnings = [];
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const save = (name: string, content: unknown) =>
  writeFile(join(directory, name), typeof content === "string" ? content : JSON.stringify(content));
const create = (timeout?: number) =>
  createWorkspaceStarters({ directory, timeout, warn: (_, problem) => warnings.push(problem) });
/** A command that runs this JavaScript. */
const node = (script: string) => [process.execPath, "-e", script];

describe("workspace starters", () => {
  it("lists nothing without the directory", async () => {
    await rm(directory, { recursive: true });
    expect(await create()()).toEqual([]);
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
    expect(await create()()).toEqual([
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
    const list = create();
    const [[first], [second]] = [await list(), await list()];
    expect(first?.items[0]?.cwd).toBe(homedir());
    expect(first?.items[0]?.title).not.toBe(second?.items[0]?.title);
  });

  it("shares one run among requests at the same time", async () => {
    await save("live.json", {
      title: "Live",
      command: node("console.log(JSON.stringify({items:[{title:String(process.pid),cwd:'/'}]}))"),
    });
    const list = create();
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
    const list = create();
    expect(await list()).toMatchObject([{ title: "Bad", items: [], error }]);
    await list();
    expect(warnings).toEqual([error]);
  });

  it("gives up on a slow command", async () => {
    await save("slow.json", { title: "Slow", command: node("setTimeout(()=>{},60000)") });
    expect(await create(300)()).toMatchObject([
      { error: "The command took longer than 0.3 seconds" },
    ]);
  });

  it("skips a broken file, logs it once and keeps the others", async () => {
    await save("a-broken.json", "{");
    await save("b-both.json", { title: "Both", items: [], command: ["/bin/ls"] });
    await save("c-relative.json", { title: "Relative", items: [{ title: "x", cwd: "x" }] });
    await save("d-good.json", { title: "Good", items: [] });
    await save("readme.md", "not a starter");
    const list = create();
    expect((await list()).map(({ id }) => id)).toEqual(["d-good"]);
    await list();
    expect(warnings).toHaveLength(3);
    expect(warnings).toContainEqual(expect.stringContaining("must be absolute or start with ~/"));
  });
});
