import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  createDaemonTestContext,
  type DaemonTestContext,
} from "../server/test-utils/daemon-test-context.js";
import { WorkspaceAutoName } from "../server/workspace-auto-name.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

/** Writes down whom it was asked about, then does what the test says. */
const PROGRAM = `
const fs = require("node:fs");
const [folder, chat] = process.argv.slice(1);
fs.appendFileSync(folder + "/asked", chat + "\\n");
const says = fs.readFileSync(folder + "/says", "utf8");
if (says === "FAIL") process.exit(1);
if (says === "HANG") setTimeout(() => {}, 60000);
else process.stdout.write(says);
`;
const PROMPT = 'Play the story "old-house".';

let ctx: DaemonTestContext;
let root: string;
let stories: string;
const askSmallModel = vi.spyOn(WorkspaceAutoName.prototype, "scheduleForDirectory");

const start = () => createDaemonTestContext({ paseoHomeRoot: root, cleanup: false });
const says = (text: string) => writeFile(join(root, "says"), text);
const asked = async () =>
  existsSync(join(root, "asked"))
    ? (await readFile(join(root, "asked"), "utf8")).trim().split("\n")
    : [];

beforeEach(async () => {
  askSmallModel.mockReset();
  root = await realpath(await createTempDir("starter-titles-", { cleanup: "manual" }));
  stories = join(root, "stories");
  const starters = join(root, ".paseo", "workspace-starters");
  await mkdir(stories);
  await mkdir(starters, { recursive: true });
  await says("");
  await writeFile(
    join(starters, "game.json"),
    JSON.stringify({
      title: "Game",
      workspaceTitleCommand: [process.execPath, "-e", PROGRAM, root],
      items: [
        { title: "Old house", cwd: stories, prompt: PROMPT },
        { title: "New story", cwd: stories, prompt: "Start a new story." },
      ],
    }),
  );
  ctx = await start();
});
afterEach(async () => {
  await ctx.cleanup();
  await removeTempDir(root);
});

async function choose(prompt: string, title?: string) {
  const created = await ctx.client.createWorkspace({
    source: { kind: "directory", path: stories },
    title,
    agent: { config: { provider: "codex", cwd: stories }, initialPrompt: prompt },
  });
  if (!created.workspace || !created.agent) throw new Error(created.error ?? "Not created");
  await ctx.client.waitForFinish(created.agent.id);
  return { created, workspace: created.workspace.id, chat: created.agent.id };
}

async function titles({ workspace, chat }: { workspace: string; chat: string }) {
  const { entries } = await ctx.client.fetchWorkspaces();
  const agent = await ctx.client.fetchAgent({ agentId: chat });
  return [entries.find(({ id }) => id === workspace)?.name, agent?.agent.title];
}

/** One more turn, and the program's answer after it. */
async function turn(chat: string) {
  const before = (await asked()).length;
  await ctx.client.sendMessage(chat, "Go on");
  await ctx.client.waitForFinish(chat);
  await expect.poll(async () => (await asked()).length, { timeout: 10_000 }).toBe(before + 1);
}

test("a chosen item names the workspace and its chat at once, without a model", async () => {
  const story = await choose(PROMPT);
  expect(story.created.workspace?.name).toBe("Old house");
  expect(story.created.agent?.title).toBe("Old house");
  await expect.poll(asked, { timeout: 10_000 }).toEqual([story.chat]);
  expect(await titles(story)).toEqual(["Old house", "Old house"]);
  expect(askSmallModel).not.toHaveBeenCalled();
}, 60_000);

test("own words in the same folder, or a title of the app, change nothing", async () => {
  await says("Not this");
  const own = await choose("What is in this folder?");
  expect(await titles(own)).toEqual(["What is in this folder?", "What is in this folder?"]);
  expect(askSmallModel).toHaveBeenCalledTimes(1);
  const given = await choose(PROMPT, "Mine");
  expect(await titles(given)).toEqual(["Mine", PROMPT]);
  expect(await asked()).toEqual([]);
}, 60_000);

test("a new story takes its name after the turn in which the program knows it", async () => {
  const story = await choose("Start a new story.");
  await expect.poll(asked, { timeout: 10_000 }).toHaveLength(1);
  await turn(story.chat);
  expect(await titles(story)).toEqual(["New story", "New story"]);
  await says("The lake\n");
  await turn(story.chat);
  await expect.poll(() => titles(story), { timeout: 5_000 }).toEqual(["The lake", "The lake"]);

  await ctx.cleanup();
  ctx = await start();
  await says("The deep lake");
  await turn(story.chat);
  await expect
    .poll(() => titles(story), { timeout: 5_000 })
    .toEqual(["The deep lake", "The deep lake"]);
}, 90_000);

test("a name the user gave stays, also after a restart", async () => {
  const story = await choose("Start a new story.");
  await expect.poll(asked, { timeout: 10_000 }).toHaveLength(1);
  await ctx.client.setWorkspaceTitle(story.workspace, "Evenings");
  await says("The lake");
  await turn(story.chat);
  await expect.poll(() => titles(story), { timeout: 5_000 }).toEqual(["Evenings", "The lake"]);

  // The program's name by chance: still the user's own.
  await ctx.client.setWorkspaceTitle(story.workspace, "The lake");
  await ctx.client.updateAgent(story.chat, { name: "My chat" });
  await ctx.cleanup();
  ctx = await start();
  await says("The deep lake");
  await turn(story.chat);
  await expect.poll(() => titles(story), { timeout: 5_000 }).toEqual(["The lake", "My chat"]);
  // Nothing is left to name, so the program is not asked any more.
  await expect
    .poll(
      async () => {
        const agent = await ctx.client.fetchAgent({ agentId: story.chat });
        return agent?.agent.metadata;
      },
      { timeout: 5_000 },
    )
    .toEqual({ "ypaseo.starter": { starter: "game", workspace: null, chat: null } });
  await ctx.client.sendMessage(story.chat, "Go on");
  await ctx.client.waitForFinish(story.chat);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await asked()).toHaveLength(3);
}, 90_000);

test("a program that fails or hangs changes nothing", async () => {
  const story = await choose(PROMPT);
  await expect.poll(asked, { timeout: 10_000 }).toHaveLength(1);
  await says("FAIL");
  await turn(story.chat);
  await says("HANG");
  await turn(story.chat);
  expect(await titles(story)).toEqual(["Old house", "Old house"]);
  // The next turn waits until the hanging program is ended, then its name counts.
  await says("The lake");
  await turn(story.chat);
  await expect.poll(() => titles(story), { timeout: 5_000 }).toEqual(["The lake", "The lake"]);
}, 90_000);

test("a second chat in the workspace does not change its title", async () => {
  const story = await choose(PROMPT);
  await expect.poll(asked, { timeout: 10_000 }).toHaveLength(1);
  await says("The lake");
  const second = await ctx.client.createAgent({
    workspaceId: story.workspace,
    provider: "codex",
    cwd: stories,
    initialPrompt: PROMPT,
  });
  await ctx.client.waitForFinish(second.id);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(await asked()).toEqual([story.chat]);
  expect(await titles(story)).toEqual(["Old house", "Old house"]);
}, 60_000);
