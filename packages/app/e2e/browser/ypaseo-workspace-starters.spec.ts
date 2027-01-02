// YPaseo fork: see YPASEO.md (workspace starters). A program's rows in the New workspace project
// picker: opened, searched, chosen with and without a draft, by mouse and by Evil's key.
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import {
  connectNewWorkspaceDaemonClient,
  expectNewWorkspaceDraft,
  fillNewWorkspaceDraft,
} from "../support/helpers/new-workspace";

const EVIDENCE_DIR = process.env.YPASEO_STARTERS_EVIDENCE_DIR;
const PROMPT = "Let us bake the bread.";

let root: string;
let starters: string;

test.beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "starters-e2e-")));
  starters = join(process.env.E2E_PASEO_HOME!, "workspace-starters");
  await Promise.all(["bread", "soup"].map((name) => mkdir(join(root, name))));
  await mkdir(starters, { recursive: true });
  await writeFile(
    join(starters, "recipes.json"),
    JSON.stringify({
      title: "Recipes",
      description: "Cook something you know",
      icon: "cooking-pot",
      agent: { provider: "mock", model: "bursty-stream", chatDisplay: "full" },
      items: [
        {
          title: "Bread",
          cwd: join(root, "bread"),
          usedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
          prompt: PROMPT,
        },
        { title: "Soup", cwd: join(root, "soup"), description: "For a cold day" },
      ],
    }),
  );
  await writeFile(
    join(starters, "broken.json"),
    JSON.stringify({ title: "Broken", command: ["/bin/ls", "/does-not-exist"] }),
  );
});
test.afterAll(async () => {
  await rm(starters, { recursive: true, force: true });
  await rm(root, { recursive: true, force: true });
});

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

const trigger = (page: Page) => page.getByTestId("new-workspace-project-picker-trigger");
const recipes = (page: Page) => page.getByTestId("ypaseo-starter-recipes");
const item = (page: Page, index: number) =>
  page.getByTestId(`ypaseo-starter-item-recipes-${index}`);

async function openNew(page: Page): Promise<void> {
  await gotoAppShell(page);
  await page.goto("/new");
  await expect(trigger(page)).toContainText("Scratch workspace", { timeout: 30_000 });
}

async function removeStartedProjects(): Promise<void> {
  const client = await connectNewWorkspaceDaemonClient();
  try {
    const { entries } = await client.fetchWorkspaces();
    const ids = entries.flatMap(({ projectId, projectRootPath }) =>
      projectId && projectRootPath?.startsWith(root) ? [projectId] : [],
    );
    for (const id of new Set(ids)) await client.removeProject(id);
  } finally {
    await client.close();
  }
}

/** The chat that a starter began: its folder, its settings and what it was sent. */
async function startedAgent(folder: string) {
  const client = await connectNewWorkspaceDaemonClient();
  try {
    const { entries } = await client.fetchAgents();
    return entries.map((entry) => entry.agent).find((agent) => agent.cwd === join(root, folder));
  } finally {
    await client.close();
  }
}

for (const phone of [false, true]) {
  const size = phone ? "phone" : "desktop";
  test(`starters in the project picker on the ${size}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await openNew(page);

    await trigger(page).click();
    await expect(recipes(page)).toContainText("Cook something you know");
    await shot(page, `starters-${size}-1-projects`);
    await recipes(page).click();
    await expect(item(page, 0)).toContainText("2h ago");
    await expect(item(page, 1)).toContainText("For a cold day");
    await expect(page.getByTestId("new-workspace-project-picker-add-project")).toHaveCount(0);
    await shot(page, `starters-${size}-2-items`);

    // Back, and a starter whose command failed says why.
    await page.getByTestId("ypaseo-starter-back").click();
    await page.getByTestId("ypaseo-starter-broken").click();
    await expect(page.getByText(/does-not-exist/)).toBeVisible();
    await page.getByTestId("ypaseo-starter-back").click();

    // A draft stays; only the folder and the settings change.
    await recipes(page).click();
    await page.getByPlaceholder("Search Recipes").fill("sou");
    await expect(item(page, 0)).toHaveCount(0);
    await item(page, 1).click();
    await expect(trigger(page)).toContainText("Soup");
    await fillNewWorkspaceDraft(page, "My own words");
    await trigger(page).click();
    await recipes(page).click();
    await item(page, 0).click();
    await expect(trigger(page)).toContainText("Bread");
    await expectNewWorkspaceDraft(page, "My own words");
    await expect(page.getByText("Bursty stream").first()).toBeVisible();
    await shot(page, `starters-${size}-3-draft`);
    await fillNewWorkspaceDraft(page, "");
  });
}

test("a few letters and Enter start the chat, with its settings", async ({ page }) => {
  test.setTimeout(120_000);
  await openNew(page);
  await trigger(page).click();
  await page.keyboard.type("bre");
  await expect(item(page, 0)).toContainText("Recipes · 2h ago");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/workspace\//, { timeout: 60_000 });
  await expect(page.getByText(PROMPT).first()).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => (await startedAgent("bread"))?.labels["ypaseo.chat-display"])
    .toBe("full");
  expect((await startedAgent("bread"))?.model).toBe("bursty-stream");
  await shot(page, "starters-4-chat");

  // The next workspace starts from the user's own settings, not the starter's.
  await page.goto("/new");
  await expect(trigger(page)).toContainText("Scratch workspace");
  await expect(page.getByText("Bursty stream")).toHaveCount(0);
  await removeStartedProjects();
});

test("Evil's SPC n s picks an item from anywhere", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() =>
    localStorage.setItem(
      "ypaseo-evil-settings",
      JSON.stringify({ state: { enabled: true }, version: 0 }),
    ),
  );
  await gotoAppShell(page);
  await expect(page.getByTestId("sidebar-global-new-workspace")).toBeVisible({ timeout: 30_000 });
  // The command needs a connected host, which fills the sidebar.
  await expect(page.getByTestId("sidebar-agent-list-skeleton")).toHaveCount(0, { timeout: 30_000 });
  await page.keyboard.press("Escape");
  for (const key of ["Space", "n", "s"]) await page.keyboard.press(key);
  await page.keyboard.type("soup");
  await expect(page.locator(".ev-pal-row[data-active=true]")).toContainText("Soup");
  await shot(page, "starters-5-palette");
  await page.keyboard.press("Enter");
  await expect(trigger(page)).toContainText("Soup", { timeout: 30_000 });
});
