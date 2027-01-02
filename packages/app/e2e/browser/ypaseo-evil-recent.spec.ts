// YPaseo fork: see YPASEO.md. Evil's recency cycling (commands/recent-places.web.ts): Cmd+N and
// `[ [` go to older places, Cmd+M, `] ]` and `[ ]` to newer ones, through a list of places (a
// workspace with its tab) in most-recently-used order. A held Cmd, or bracket presses in quick
// succession, keep walking a frozen order; separate presses toggle between the last two places.
// Cmd+K opens the new-workspace flow. Evil is off by default, so the test seeds it on.
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, gotoWorkspace, waitForTabBar } from "../support/helpers/launcher";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { switchWorkspaceViaSidebar } from "../support/helpers/workspace-ui";

type ThemeName = "light" | "dark";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

/** Longer than the bracket cycle's window (BRACKET_CYCLE_MS, 1.2 s). */
const PAST_BRACKET_WINDOW_MS = 3000;

async function seedStorage(page: Page, theme: ThemeName) {
  await page.addInitScript(
    ({ themeName, evilOn }) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: themeName }));
      localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    { themeName: theme, evilOn: EVIL_ON },
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function feedback(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-feedback");
}

async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    if ((await modeBadge(page).textContent()) === "NORMAL") return;
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** Where the app is: the route and the selected tab of the focused pane. */
async function where(page: Page): Promise<string> {
  const tab = await page.evaluate(() => {
    const selected = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid^="workspace-tab-"][aria-selected="true"]',
      ),
    ].filter((element) => element.getClientRects().length > 0);
    return selected.map((element) => element.dataset.testid ?? "").join(",");
  });
  return `${new URL(page.url()).pathname} ${tab}`;
}

async function expectAt(page: Page, place: string): Promise<void> {
  await expect.poll(() => where(page), { timeout: 15_000 }).toBe(place);
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

async function seedThreeWorkspaces() {
  const workspace = await seedWorkspace({
    repoPrefix: "evil-recent-",
    title: "Recent A",
    repo: { files: [{ path: "notes.md", content: "# Notes\n" }] },
  });
  const others: string[] = [];
  for (const title of ["Recent B", "Recent C"]) {
    const created = await workspace.client.createWorkspace({
      source: { kind: "directory", path: workspace.repoPath },
      title,
    });
    expect(created.error).toBeNull();
    others.push(String(created.workspace?.id));
  }
  return { workspace, b: others[0], c: others[1] };
}

for (const theme of ["light", "dark"] as const) {
  test(`evil recent: Cmd+N, Cmd+M and the bracket keys walk recent places (${theme})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    await seedStorage(page, theme);
    const { workspace, b, c } = await seedThreeWorkspaces();
    try {
      const serverId = getServerId();
      // Workspace A with two tabs (a1, then a2), then B, then C. Most recent first: C, B, A:a2.
      await gotoWorkspace(page, workspace.workspaceId);
      await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
      await clickNewChat(page);
      await toNormal(page);
      const a1 = await where(page);
      await clickNewChat(page);
      await toNormal(page);
      await expect.poll(() => where(page)).not.toBe(a1);
      const a2 = await where(page);
      // A fresh workspace may show no tab: its place is the workspace alone.
      await switchWorkspaceViaSidebar({ page, serverId, workspaceId: b });
      await waitForTabBar(page);
      await page.waitForTimeout(500);
      const atB = await where(page);
      await switchWorkspaceViaSidebar({ page, serverId, workspaceId: c });
      await waitForTabBar(page);
      await page.waitForTimeout(500);
      const atC = await where(page);
      await toNormal(page);

      // The first press goes back at once; the next ones only move the mark in the list, and
      // the app goes to the marked place when Cmd is up.
      const list = page.getByTestId("ypaseo-evil-recent");
      const marked = list.locator('[data-active="true"]');
      const down = (repeat = false) =>
        page.evaluate((isRepeat) => {
          (document.activeElement ?? document.body).dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "n",
              code: "KeyN",
              metaKey: true,
              repeat: isRepeat,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, repeat);
      await page.keyboard.down("Meta");
      await page.keyboard.press("n");
      await expectAt(page, atB);
      await page.keyboard.press("n");
      await expect(marked).toContainText("Recent A");
      await expect(list).toContainText("3/");
      await shoot(page, testInfo, `recent-held-${theme}`);
      await expectAt(page, atB);
      await page.keyboard.press("m");
      await expect(marked).toContainText("Recent B");
      await page.keyboard.press("n");
      await page.keyboard.up("Meta");
      await expect(list).toHaveCount(0);
      await expectAt(page, a2);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // Held down, Cmd+N opens the list where it is: its repeats don't run on.
      await page.keyboard.down("Meta");
      await down();
      await expectAt(page, atC);
      for (let i = 0; i < 6; i++) await down(true);
      await expect(marked).toContainText("Recent C");
      await expect(list).toContainText("2/");
      // Pressed again in the list, they do.
      await down();
      await down(true);
      await expect(list).toContainText("4/");
      // Escape goes back to where it started.
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
      await page.keyboard.up("Meta");
      await expectAt(page, a2);
      // It also opens when the key sends no repeats, and a row takes a click.
      await page.keyboard.down("Meta");
      await page.keyboard.press("n");
      await expect(list).toBeVisible();
      const row = (await list.getByTestId("ypaseo-evil-recent-row").first().boundingBox())!;
      await page.mouse.click(row.x + 40, row.y + 10);
      await expect(list).toHaveCount(0);
      await page.keyboard.up("Meta");
      await expectAt(page, a2);

      // Separate presses toggle between the last two places: A:a2 and C. Cmd+M right after a
      // press finds nothing newer.
      await page.keyboard.press("Meta+m");
      await expect(feedback(page)).toHaveText("Newest place");
      await expectAt(page, a2);
      await page.keyboard.press("Meta+n");
      await expectAt(page, atC);
      await page.keyboard.press("Meta+n");
      await expectAt(page, a2);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // Two tabs of one workspace are two places: from a1, Cmd+N goes back to a2.
      await page.keyboard.press("g");
      await page.keyboard.press("Shift+T");
      await expectAt(page, a1);
      await page.keyboard.press("Meta+n");
      await expectAt(page, a2);
      await page.keyboard.press("Meta+n");
      await expectAt(page, a1);
      // Now: a1, a2, C, B. Back to a2 for the bracket checks: a2, a1, C, B.
      await page.keyboard.press("Meta+n");
      await expectAt(page, a2);

      // [ [ twice within the window: two places back (a2 -> a1 -> C).
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expectAt(page, a1);
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expectAt(page, atC);
      // ] ] goes newer inside the same cycle, and [ ] too.
      await page.keyboard.press("]");
      await page.keyboard.press("]");
      await expectAt(page, a1);
      await page.keyboard.press("[");
      await page.keyboard.press("]");
      await expectAt(page, a2);
      // The newest end clamps.
      await page.keyboard.press("]");
      await page.keyboard.press("]");
      await expect(feedback(page)).toHaveText("Newest place");
      await expectAt(page, a2);
      await page.waitForTimeout(PAST_BRACKET_WINDOW_MS);

      // [ [ presses 3 s apart toggle: a2 -> a1 -> a2.
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expectAt(page, a1);
      await page.waitForTimeout(PAST_BRACKET_WINDOW_MS);
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expectAt(page, a2);
      await page.waitForTimeout(PAST_BRACKET_WINDOW_MS);

      // The oldest end clamps, and says so: a count walks the whole list. (The oldest place is
      // B, or a first tab A showed before a1, depending on how the workspace opened.)
      await page.keyboard.press("9");
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expect(feedback(page)).toContainText("Oldest place");
      await expect.poll(() => where(page)).not.toBe(a2);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(PAST_BRACKET_WINDOW_MS);
      await toNormal(page);

      // Insert stays Insert: from a1's composer, Cmd+N lands in a2's composer, typing.
      await page.keyboard.press("Meta+n");
      await expectAt(page, a2);
      await page.keyboard.press("g");
      await page.keyboard.press("Shift+T");
      await expectAt(page, a1);
      await page.keyboard.press("i");
      await expect(modeBadge(page)).toHaveText("INSERT");
      await page.keyboard.press("Meta+n");
      await expectAt(page, a2);
      await page.waitForTimeout(800);
      await expect(modeBadge(page)).toHaveText("INSERT");
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.matches("[data-prompt-editor]")))
        .toBe(true);
      await page.keyboard.press("Escape");
      await toNormal(page);

      // The list survives a reload.
      const stored = await page.evaluate(() => localStorage.getItem("ypaseo.evil.recent-places"));
      expect(JSON.parse(stored ?? "[]").length).toBeGreaterThanOrEqual(4);

      // Cmd+K opens the new-workspace flow.
      await page.keyboard.press("Meta+k");
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe("/new");
    } finally {
      await workspace.cleanup();
    }
  });
}
