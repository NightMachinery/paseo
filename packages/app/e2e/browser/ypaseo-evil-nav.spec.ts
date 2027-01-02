// YPaseo fork: see YPASEO.md. Evil's navigation layer: link hints (f, F, y f, inside a menu),
// the list cursor in the sidebar, the file tree and the changed files, keys in a stock menu, n
// to the workspace that needs attention, the permission and question keys, and staying in
// Normal mode across pane moves, and M-x and the cheatsheet from an open menu. Evil is off by
// default, so each test seeds its setting on.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import {
  clickNewChat,
  getActiveTabTestId,
  gotoWorkspace,
  waitForTabBar,
} from "../support/helpers/launcher";
import { openFileFromExplorer } from "../support/helpers/file-explorer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { waitForPermissionPrompt } from "../support/helpers/permissions";
import { waitForQuestionPrompt } from "../support/helpers/questions";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import {
  switchWorkspaceViaSidebar,
  waitForWorkspaceInSidebar,
} from "../support/helpers/workspace-ui";
import { buildHostWorkspaceRoute } from "../../src/utils/host-routes";

type ThemeName = "light" | "dark";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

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

function ring(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-cursor-ring");
}

function sidebarRow(page: Page, workspaceId: string): Locator {
  return page.getByTestId(`sidebar-workspace-row-${getServerId()}:${workspaceId}`);
}

/** Backs out of any text box to Normal mode with nothing selected and no cursor. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const text = await modeBadge(page).textContent();
    const selected = await page.locator('[data-ypaseo-evil-selected="true"]').count();
    const cursor = await ring(page).count();
    if (text === "NORMAL" && selected === 0 && cursor === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** Waits until the cursor ring is drawn over the given row. */
async function expectRingOn(page: Page, row: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const ringBox = await ring(page).boundingBox();
      const rowBox = await row.boundingBox();
      return ringBox !== null && rowBox !== null && Math.abs(ringBox.y - rowBox.y) < 4;
    })
    .toBe(true);
}

/** Waits until the open menu has finished fading in. */
async function expectMenuSettled(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const surface = [...document.querySelectorAll('[data-menu-surface="true"]')].at(-1);
        return surface ? getComputedStyle(surface).opacity : "";
      }),
    )
    .toBe("1");
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

/** The label of the hint tag of a target (each tag records its target's top-left corner). */
async function hintLabelFor(page: Page, target: Locator): Promise<string> {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("hint target is not visible");
  }
  const label = await page.evaluate(
    ({ x, y }) => {
      const tags = [...document.querySelectorAll<HTMLElement>(".ev-hint")];
      const near = tags.find(
        (tag) =>
          Math.abs(Number(tag.dataset.targetX) - Math.max(0, x)) < 2 &&
          Math.abs(Number(tag.dataset.targetY) - Math.max(0, y)) < 2,
      );
      return near?.dataset.testid?.replace("ypaseo-evil-hint-", "") ?? "";
    },
    { x: box.x, y: box.y },
  );
  if (!label) {
    throw new Error("no hint tag at the target");
  }
  return label;
}

/** How many hint tags sit inside and outside the region holding the element with this test id
 * (the sidebar for "sidebar-footer"). */
async function tagsInside(
  page: Page,
  testId: string,
): Promise<{ inside: number; outside: number }> {
  return page.evaluate((id) => {
    const marker = [...document.querySelectorAll(`[data-testid="${id}"]`)].find(
      (element) => element.getClientRects().length > 0,
    );
    const rect = marker?.parentElement?.getBoundingClientRect();
    const tags = [...document.querySelectorAll<HTMLElement>(".ev-hint")];
    const inside = tags.filter((tag) => {
      const x = Number(tag.dataset.targetX);
      const y = Number(tag.dataset.targetY);
      return (
        rect !== undefined &&
        x >= rect.left - 1 &&
        x < rect.right &&
        y >= rect.top - 1 &&
        y < rect.bottom
      );
    }).length;
    return { inside, outside: tags.length - inside };
  }, testId);
}

/** How many hint tags target something in a list (rows), elsewhere in its region, or outside it. */
async function tagsIn(
  page: Page,
  listTestId: string,
  regionTestId: string,
): Promise<{ rows: number; region: number; elsewhere: number }> {
  return page.evaluate(
    ({ listId, regionId }) => {
      const shown = (id: string) =>
        [...document.querySelectorAll(`[data-testid="${id}"]`)]
          .find((element) => element.getClientRects().length > 0)
          ?.getBoundingClientRect();
      const list = shown(listId);
      const region = shown(regionId);
      const within = (rect: DOMRect | undefined, x: number, y: number) =>
        rect !== undefined &&
        x >= rect.left - 1 &&
        x < rect.right &&
        y >= rect.top - 1 &&
        y < rect.bottom;
      const counts = { rows: 0, region: 0, elsewhere: 0 };
      for (const tag of document.querySelectorAll<HTMLElement>(".ev-hint")) {
        const x = Number(tag.dataset.targetX);
        const y = Number(tag.dataset.targetY);
        if (within(list, x, y)) counts.rows += 1;
        else if (within(region, x, y)) counts.region += 1;
        else counts.elsewhere += 1;
      }
      return counts;
    },
    { listId: listTestId, regionId: regionTestId },
  );
}

async function typeLabel(page: Page, label: string): Promise<void> {
  for (const letter of label) {
    await page.keyboard.press(letter);
  }
}

/** Two workspaces in one project, the first shown with an agent tab. */
async function seedTwoWorkspaces(page: Page, prefix: string) {
  const workspace = await seedWorkspace({ repoPrefix: prefix, title: "Nav one" });
  const created = await workspace.client.createWorkspace({
    source: { kind: "directory", path: workspace.repoPath },
    title: "Nav two",
  });
  expect(created.error).toBeNull();
  const otherId = created.workspace?.id ?? "";
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAppShell(page);
  await waitForWorkspaceInSidebar(page, { serverId: getServerId(), workspaceId: otherId });
  await switchWorkspaceViaSidebar({
    page,
    serverId: getServerId(),
    workspaceId: workspace.workspaceId,
  });
  await waitForTabBar(page);
  await clickNewChat(page);
  await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
  return { workspace, otherId };
}

for (const theme of ["light", "dark"] as const) {
  test(`evil nav (${theme}): hints click, open menus, copy, and stay inside a menu`, async ({
    page,
  }, testInfo) => {
    await seedStorage(page, theme);
    const { workspace, otherId } = await seedTwoWorkspaces(page, `evil-nav-hints-${theme}-`);
    try {
      // f labels what can be clicked in the whole window, the sidebar included.
      await page.keyboard.press("f");
      await expect(modeBadge(page)).toHaveText("HINTS");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      await shoot(page, testInfo, `${theme}-hints`);
      const mainTags = await tagsInside(page, "sidebar-footer");
      expect(mainTags.inside).toBeGreaterThan(2);
      expect(mainTags.outside).toBeGreaterThan(0);
      // The main header's sidebar button has one too.
      await hintLabelFor(page, page.getByTestId("menu-button").filter({ visible: true }).first());
      // Nothing on the sidebar's edge: its resize handle is not a target.
      const sidebarRight = await page.evaluate(
        () =>
          document
            .querySelector('[data-testid="sidebar-footer"]')
            ?.parentElement?.getBoundingClientRect().right ?? 0,
      );
      const onEdge = await page.evaluate(
        (right) =>
          [...document.querySelectorAll<HTMLElement>(".ev-hint")].filter((tag) => {
            const x = Number(tag.dataset.targetX);
            return x >= right - 8 && x < right;
          }).length,
        sidebarRight,
      );
      expect(onEdge).toBe(0);
      // A workspace row's tag, chosen from the main area, opens it and stays in Normal.
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, otherId)));
      await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);
      const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(otherRoute);
      await page.waitForTimeout(400);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // With the sidebar focused (M-1), f still labels the whole window, sidebar first; a label
      // clicks a row.
      await toNormal(page);
      await page.keyboard.press("Alt+1");
      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      const sidebarTags = await tagsInside(page, "sidebar-footer");
      expect(sidebarTags.inside).toBeGreaterThan(2);
      expect(sidebarTags.outside).toBeGreaterThan(0);
      await shoot(page, testInfo, `${theme}-hints-sidebar`);
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, workspace.workspaceId)));
      await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);
      const firstRoute = buildHostWorkspaceRoute(getServerId(), workspace.workspaceId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(firstRoute);

      // ...and a toolbar button, back in the main region.
      await toNormal(page);
      await page.keyboard.press("Alt+2");
      const explorerToggle = page
        .getByTestId("workspace-explorer-toggle")
        .filter({ visible: true })
        .first();
      const explorer = page.getByTestId("workspace-explorer-sidebar").filter({ visible: true });
      const explorerWasOpen = (await explorer.count()) > 0;
      await page.keyboard.press("f");
      await typeLabel(page, await hintLabelFor(page, explorerToggle));
      await expect(explorer).toHaveCount(explorerWasOpen ? 0 : 1);

      // DEL steps back, ESC cancels.
      await toNormal(page);
      await page.keyboard.press("f");
      const original = await tagBoxes(page);
      const outlines = page.locator(".ev-hints > svg > g > rect");
      await expect(outlines).toHaveCount(0);
      await page.keyboard.press("a");
      const remaining = original.filter((tag) => tag.label.startsWith("a"));
      await expect(outlines).toHaveCount(remaining.length);
      expect(await tagBoxes(page)).toEqual(remaining);
      await page.keyboard.press("Backspace");
      await expect(outlines).toHaveCount(0);
      expect(await tagBoxes(page)).toEqual(original);
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // y f copies a target's text and says what it copied.
      await page.keyboard.press("Alt+1");
      await page.keyboard.press("Escape");
      await page.keyboard.press("y");
      await page.keyboard.press("f");
      await expect(page.locator(".ev-hint").first()).toHaveAttribute("data-family", "general");
      await expect(page.locator('.ev-hint:not([data-family="general"])')).toHaveCount(0);
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, workspace.workspaceId)));
      await expect(feedback(page)).toContainText("Copied");

      // F opens a row's context menu; hints in an open menu label only its items.
      await page.keyboard.press("Alt+1");
      await page.keyboard.press("Escape");
      await page.keyboard.press("F");
      await expect(page.locator(".ev-hint").first()).toHaveAttribute("data-family", "menu");
      await expect(page.locator('.ev-hint:not([data-family="menu"])')).toHaveCount(0);
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, otherId)));
      const menu = page.getByTestId(`sidebar-workspace-context-menu-${getServerId()}:${otherId}`);
      await expect(menu).toBeVisible();
      await expectMenuSettled(page);
      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      const outside = await page.evaluate(() => {
        const surface = [...document.querySelectorAll('[data-menu-surface="true"]')].at(-1);
        const rect = surface?.getBoundingClientRect();
        if (!rect) return -1;
        return [...document.querySelectorAll<HTMLElement>(".ev-hint")].filter((tag) => {
          const x = parseFloat(tag.style.left);
          const y = parseFloat(tag.style.top);
          return x < rect.left - 2 || x > rect.right || y < rect.top - 2 || y > rect.bottom;
        }).length;
      });
      expect(outside).toBe(0);
      expect(await page.locator(".ev-hint").count()).toBeGreaterThan(2);
      await shoot(page, testInfo, `${theme}-hints-menu`);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    } finally {
      await workspace.cleanup();
    }
  });

  test(`evil nav (${theme}): the cursor ring stays on its row and under menus`, async ({
    page,
  }, testInfo) => {
    await seedStorage(page, theme);
    const { workspace } = await seedTwoWorkspaces(page, `evil-nav-ring-${theme}-`);
    try {
      await page.keyboard.press("Alt+1");
      const row = sidebarRow(page, workspace.workspaceId);
      await expectRingOn(page, row);

      // The rows move without a scroll, a resize or a new element.
      const before = (await row.boundingBox())?.y ?? 0;
      await row.evaluate((element) => {
        const block = element.parentElement;
        if (block) block.style.paddingTop = "40px";
      });
      await expect.poll(async () => (await row.boundingBox())?.y ?? 0).toBeGreaterThan(before + 30);
      await expectRingOn(page, row);

      // The ring belongs to the row's layer, so a menu opened over the row covers it.
      await row.click({ button: "right" });
      await expectMenuSettled(page);
      const inRow = await ring(page).evaluate(
        (element) => element.closest('[data-testid^="sidebar-workspace-row-"]') !== null,
      );
      expect(inRow).toBe(true);
      await shoot(page, testInfo, `${theme}-ring-under-menu`);
      await page.keyboard.press("Escape");
    } finally {
      await workspace.cleanup();
    }
  });

  test(`evil nav (${theme}): the sidebar cursor`, async ({ page }, testInfo) => {
    await seedStorage(page, theme);
    const { workspace, otherId } = await seedTwoWorkspaces(page, `evil-nav-side-${theme}-`);
    try {
      // M-1 puts the cursor on the active row at once.
      await page.keyboard.press("Alt+1");
      await expect(ring(page)).toBeVisible();
      const position = page.getByTestId("ypaseo-evil-position");
      const start = await position.textContent();
      const activeBox = await sidebarRow(page, workspace.workspaceId).boundingBox();
      const ringBox = await ring(page).boundingBox();
      expect(Math.abs((ringBox?.y ?? 0) - (activeBox?.y ?? 0))).toBeLessThan(4);

      // j and k move the ring and the position without opening anything.
      const url = page.url();
      await page.keyboard.press("G");
      const lastText = await position.textContent();
      await page.keyboard.press("g");
      await page.keyboard.press("g");
      await expect(position).toHaveText(/^1\//);
      await page.keyboard.press("j");
      await expect(position).toHaveText(/^2\//);
      await page.keyboard.press("k");
      await expect(position).toHaveText(/^1\//);
      expect(page.url()).toBe(url);
      expect(lastText).toMatch(/^(\d+)\/\1$/);
      expect(start).toMatch(/^\d+\/\d+$/);

      // The localleader shows the row context.
      await page.keyboard.press(",");
      await expect(modeBadge(page)).toHaveText("LOCAL · WORKSPACE-ROW");
      await page.keyboard.press("Escape");

      // ESC clears the cursor, and M-1 brings it back.
      await expect(ring(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(ring(page)).toHaveCount(0);
      await expect(position).toHaveCount(0);
      await page.keyboard.press("Alt+1");
      await expect(ring(page)).toBeVisible();
      await page.keyboard.press("g");
      await page.keyboard.press("g");
      await expect(position).toHaveText(/^1\//);

      // RET opens the row under the cursor. Where the cursor is after the workspace opens is
      // not checked: the new workspace's tab takes the region, at a time that varies.
      const otherBox = await sidebarRow(page, otherId).boundingBox();
      for (let step = 0; step < 6; step++) {
        // The ring is drawn a frame after the cursor moves.
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        const box = await ring(page).boundingBox();
        if (Math.abs((box?.y ?? 0) - (otherBox?.y ?? 0)) < 4) break;
        await page.keyboard.press("j");
      }
      await expectRingOn(page, sidebarRow(page, otherId));
      await shoot(page, testInfo, `${theme}-cursor-sidebar`);
      await page.keyboard.press("Enter");
      const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(otherRoute);
    } finally {
      await workspace.cleanup();
    }
  });

  test(`evil nav (${theme}): the file tree and the changed files`, async ({ page }, testInfo) => {
    await seedStorage(page, theme);
    const workspace = await seedWorkspace({
      repoPrefix: `evil-nav-tree-${theme}-`,
      repo: {
        files: [
          { path: "alpha/one.txt", content: "one\n" },
          { path: "alpha/two.txt", content: "two\n" },
          { path: "beta/three.txt", content: "three\n" },
        ],
      },
    });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoWorkspace(page, workspace.workspaceId);
      await clickNewChat(page);
      await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
      await toNormal(page);

      // SPC f t shows the files; M-3 puts the cursor in the tree.
      await page.keyboard.press("Space");
      await page.keyboard.press("f");
      await page.keyboard.press("t");
      const tree = page.getByTestId("file-explorer-tree-scroll").filter({ visible: true });
      await expect(tree).toBeVisible({ timeout: 30_000 });
      await expect(tree.getByText("alpha", { exact: true })).toBeVisible({ timeout: 30_000 });
      await toNormal(page);

      // From the main region and with the explorer focused (M-3) alike, f labels the explorer's
      // toolbar and its rows, and the rest of the window.
      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      const fromMain = await tagsIn(
        page,
        "file-explorer-tree-scroll",
        "workspace-explorer-sidebar",
      );
      expect(fromMain.rows).toBeGreaterThan(2);
      expect(fromMain.region).toBeGreaterThan(0);
      expect(fromMain.elsewhere).toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Alt+3");
      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      const fromExplorer = await tagsIn(
        page,
        "file-explorer-tree-scroll",
        "workspace-explorer-sidebar",
      );
      expect(fromExplorer.rows).toBeGreaterThan(2);
      expect(fromExplorer.elsewhere).toBeGreaterThan(0);
      await shoot(page, testInfo, `${theme}-hints-explorer`);
      await page.keyboard.press("Escape");
      await toNormal(page);
      await page.keyboard.press("Alt+3");
      await expect(ring(page)).toBeVisible();
      const position = page.getByTestId("ypaseo-evil-position");
      await page.keyboard.press("g");
      await page.keyboard.press("g");
      await expect(position).toHaveText(/^1\//);

      // Walk down to alpha (the tree lists .git first).
      const alphaRow = await page.evaluate(() => {
        const rows = [
          ...document.querySelectorAll<HTMLElement>('[data-testid^="file-explorer-row-"]'),
        ]
          .filter((row) => /^file-explorer-row-\d+$/.test(row.dataset.testid ?? ""))
          .filter((row) => row.getClientRects().length > 0);
        return rows.findIndex((row) => row.innerText.trim() === "alpha");
      });
      expect(alphaRow).toBeGreaterThanOrEqual(0);
      for (let row = 0; row < alphaRow; row++) {
        await page.keyboard.press("j");
        await expect(position).toHaveText(new RegExp(`^${row + 2}/`));
      }
      const alphaAt = alphaRow + 1;

      // l on a folder expands it, l again goes into it, h back out and h collapses it.
      await expect(tree.getByText("one.txt", { exact: true })).toHaveCount(0);
      await page.keyboard.press("l");
      await expect(tree.getByText("one.txt", { exact: true })).toBeVisible();
      await page.keyboard.press("l");
      await expect(position).toHaveText(new RegExp(`^${alphaAt + 1}/`));
      await expectRingOn(
        page,
        tree
          .locator('[data-testid^="file-explorer-row-"]:not([data-testid$="-name"])')
          .filter({ hasText: "one.txt" }),
      );
      await shoot(page, testInfo, `${theme}-cursor-tree`);
      await page.keyboard.press("h");
      await expect(position).toHaveText(new RegExp(`^${alphaAt}/`));
      await page.keyboard.press("h");
      await expect(tree.getByText("one.txt", { exact: true })).toHaveCount(0);
      await page.keyboard.press(",");
      await expect(modeBadge(page)).toHaveText("LOCAL · TREE-ROW");
      await page.keyboard.press("Escape");

      // A changed file shows in Changes; the cursor walks it and RET opens its diff.
      await writeFile(path.join(workspace.repoPath, "README.md"), "# Changed\n");
      await writeFile(path.join(workspace.repoPath, "beta/three.txt"), "three, changed\n");
      await toNormal(page);
      await page.keyboard.press("g");
      await page.keyboard.press("c");
      const changes = page.getByTestId("changes-file-tree").filter({ visible: true });
      await expect(changes).toBeVisible({ timeout: 30_000 });
      await expect(
        changes.locator('[data-testid^="diff-tree-file-"][data-testid$="-toggle"]'),
      ).toHaveCount(2, { timeout: 30_000 });
      await toNormal(page);
      await page.keyboard.press("Alt+3");
      await expect(ring(page)).toBeVisible();
      await page.keyboard.press("G");
      const total = (await page.getByTestId("ypaseo-evil-position").textContent()) ?? "";
      expect(total).toMatch(/^(\d+)\/\1$/);
      await expectRingOn(page, changes.locator('[data-testid$="-toggle"]').last());
      await shoot(page, testInfo, `${theme}-cursor-changes`);
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("working-diff-panel").filter({ visible: true })).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await workspace.cleanup();
    }
  });
}

test("evil nav: keys in a stock menu", async ({ page }) => {
  await seedStorage(page, "light");
  const { workspace } = await seedTwoWorkspaces(page, "evil-nav-dialog-");
  try {
    // Open a workspace row's menu with the cursor's m.
    await page.keyboard.press("Alt+1");
    await expect(ring(page)).toBeVisible();
    await page.keyboard.press("m");
    const menu = page.locator('[data-menu-surface="true"]').filter({ visible: true }).last();
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText("dialog");
    const focusedIndex = () =>
      page.evaluate(() => {
        const surface = [...document.querySelectorAll('[data-menu-surface="true"]')].at(-1);
        const items = surface
          ? [
              ...surface.querySelectorAll(
                '[data-menu-item="true"]:not([data-menu-disabled="true"])',
              ),
            ]
          : [];
        return items.findIndex((item) => item === document.activeElement);
      });
    // The menu focuses its first item a frame after it opens, and again as it settles; a key
    // between the two would be undone by the second.
    await expect.poll(focusedIndex).toBe(0);
    await expectMenuSettled(page);
    await expect.poll(focusedIndex).toBe(0);
    const first = 0;
    await page.keyboard.press("j");
    await expect.poll(focusedIndex).toBe(first + 1);
    await page.keyboard.press("j");
    await page.keyboard.press("k");
    await expect.poll(focusedIndex).toBe(first + 1);
    await page.keyboard.press("G");
    const last = await focusedIndex();
    expect(last).toBeGreaterThan(first + 1);
    await page.keyboard.press("g");
    await page.keyboard.press("g");
    await expect.poll(focusedIndex).toBe(0);

    // q closes it.
    await page.keyboard.press("q");
    await expect(menu).toHaveCount(0);

    // RET presses the focused item: Copy path, the menu's first item.
    await page.keyboard.press("Alt+1");
    await page.keyboard.press("m");
    await expect(menu).toBeVisible();
    await page.keyboard.press("g");
    await page.keyboard.press("g");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);

    // `:` and `?` in an open menu close it (stock overlays trap focus) and open M-x or the
    // cheatsheet, which take the keys.
    const openRowMenu = async () => {
      await page.keyboard.press("Alt+1");
      await page.keyboard.press("m");
      await expect(menu).toBeVisible();
      await expectMenuSettled(page);
    };
    await openRowMenu();
    await page.keyboard.press(":");
    await expect(page.getByTestId("ypaseo-evil-mx")).toBeVisible();
    await expect(modeBadge(page)).toHaveText("M-x");
    await expect(menu).toHaveCount(0);
    await page.keyboard.type("pin");
    await expect(page.getByTestId("ypaseo-evil-mx-input")).toHaveValue("pin");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ypaseo-evil-mx")).toHaveCount(0);
    await openRowMenu();
    await page.keyboard.press("?");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toHaveCount(0);
  } finally {
    await workspace.cleanup();
  }
});

test("evil nav: pane moves stay in Normal mode", async ({ page }) => {
  await seedStorage(page, "light");
  const workspace = await seedWorkspace({ repoPrefix: "evil-nav-panes-" });
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    const panes = page.locator('[data-testid^="workspace-pane-"]').filter({ visible: true });
    const before = await panes.count();
    await page.keyboard.press("Space");
    await page.keyboard.press("w");
    await page.keyboard.press("v");
    await expect(panes).toHaveCount(before + 1, { timeout: 15_000 });
    await expect(modeBadge(page)).toHaveText("NORMAL");

    const lineLeft = async () =>
      Math.round((await page.getByTestId("ypaseo-evil-region-line").boundingBox())?.x ?? -1);
    // Two moves in a row with no ESC between them.
    await page.keyboard.press("Control+w");
    await page.keyboard.press("h");
    await expect.poll(lineLeft).toBeGreaterThanOrEqual(0);
    const left = await lineLeft();
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await page.keyboard.press("Control+w");
    await page.keyboard.press("l");
    await expect.poll(lineLeft).toBeGreaterThan(left);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await page.keyboard.press("Control+w");
    await page.keyboard.press("h");
    await expect.poll(lineLeft).toBe(left);
    await expect(modeBadge(page)).toHaveText("NORMAL");

    // i still goes into the composer stock focused.
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");
  } finally {
    await workspace.cleanup();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`evil nav (${theme}): n finds the waiting workspace, and , y / , n answer`, async ({
    page,
  }, testInfo) => {
    await seedStorage(page, theme);
    const waiting = await seedMockAgentWorkspace({
      repoPrefix: `evil-nav-perm-${theme}-`,
      title: "Waiting agent",
      initialPrompt: "Emit synthetic plan approval.",
    });
    const quiet = await seedWorkspace({ repoPrefix: `evil-nav-quiet-${theme}-` });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoWorkspace(page, quiet.workspaceId);
      await clickNewChat(page);
      await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
      await waitForWorkspaceInSidebar(page, {
        serverId: getServerId(),
        workspaceId: waiting.workspaceId,
      });
      await expect(
        sidebarRow(page, waiting.workspaceId).getByTestId("workspace-status-indicator-needs_input"),
      ).toBeVisible({ timeout: 60_000 });
      await toNormal(page);

      // n goes to the workspace waiting for an answer.
      await page.keyboard.press("n");
      const waitingRoute = buildHostWorkspaceRoute(getServerId(), waiting.workspaceId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(waitingRoute);

      // Its agent tab shows the permission card; the status line shows the context pill.
      await openAgentRoute(page, waiting);
      await waitForPermissionPrompt(page, 60_000);
      await toNormal(page);
      await expect(page.locator(".ev-pill")).toHaveText("permission", { timeout: 15_000 });
      await page.keyboard.press(",");
      await expect(modeBadge(page)).toHaveText("LOCAL · PERMISSION");
      await expect(page.getByTestId("ypaseo-evil-which-key")).toBeVisible();
      await shoot(page, testInfo, `${theme}-permission`);
      await page.keyboard.press(theme === "light" ? "y" : "n");
      await expect(page.getByTestId("permission-request-question")).toHaveCount(0, {
        timeout: 30_000,
      });
      await expect(page.locator(".ev-pill")).toHaveText("agent", { timeout: 15_000 });

      // With nothing else waiting any more, n says so (this workspace may still count, as
      // finished and unread or failed).
      await toNormal(page);
      await expect(
        sidebarRow(page, waiting.workspaceId).getByTestId("workspace-status-indicator-needs_input"),
      ).toHaveCount(0, { timeout: 30_000 });
      await page.keyboard.press("n");
      await expect(feedback(page)).toHaveText(/^No (other )?workspace needs attention$/);
    } finally {
      await waiting.cleanup();
      await quiet.cleanup();
    }
  });
}

test("evil nav: the question keys", async ({ page }) => {
  await seedStorage(page, "light");
  const session = await seedMockAgentWorkspace({
    repoPrefix: "evil-nav-question-",
    title: "Question agent",
    initialPrompt: "Emit synthetic questions.",
  });
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAgentRoute(page, session);
    await waitForQuestionPrompt(page, 120_000);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    await expect(page.locator(".ev-pill")).toHaveText("question", { timeout: 15_000 });
    const card = page.getByTestId("question-form-card").first();
    const options = card.locator('[role="radio"], [role="checkbox"]');
    await page.keyboard.press(",");
    await expect(modeBadge(page)).toHaveText("LOCAL · QUESTION");
    await page.keyboard.press("2");
    await expect(options.nth(1)).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press(",");
    await page.keyboard.press("1");
    await expect(options.nth(0)).toHaveAttribute("aria-checked", "true");
  } finally {
    await session.cleanup();
  }
});

interface HintDiagnosticsCopy {
  scope: string;
  candidates: {
    testId: string | null;
    text: string;
    rect: { left: number; top: number; right: number; bottom: number };
    hinted: boolean;
    label: string | null;
    family: string | null;
    place: import("../../src/ypaseo/evil/ui/hint-placement").HintTagPlace | null;
    miss: string | null;
  }[];
}

/** Runs the keyless hints-diagnose through M-x and reads what it copied. */
async function copyHintDiagnostics(page: Page): Promise<HintDiagnosticsCopy> {
  await page.keyboard.press("Alt+x");
  await page.getByTestId("ypaseo-evil-mx-input").fill("Copy hint diagnostics");
  await expect(page.getByTestId("ypaseo-evil-mx-row-hints-diagnose")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(feedback(page)).toContainText("Copied hint diagnostics");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  return JSON.parse(text) as HintDiagnosticsCopy;
}

/** Each hint tag's box, in viewport pixels. */
async function tagBoxes(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".ev-hint")].map((tag) => {
      const rect = tag.getBoundingClientRect();
      return {
        family: tag.dataset.family,
        label: (tag.dataset.testid ?? "").replace("ypaseo-evil-hint-", ""),
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
      };
    }),
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`evil nav (${theme}): hints show only what is on screen, on a long transcript`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(240_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(
      ({ themeName, evilOn }) => {
        localStorage.setItem(
          "@paseo:app-settings",
          JSON.stringify({ theme: themeName, chatDisplay: "collapseToolCalls" }),
        );
        localStorage.setItem("ypaseo-evil-settings", evilOn);
      },
      { themeName: theme, evilOn: EVIL_ON },
    );
    // Prompts (each one a tick on the chat outline), runs of commands that collapse into groups,
    // and hover-only message toolbars: what piled up as phantom tags.
    const agent = await seedMockAgentWorkspace({
      repoPrefix: `evil-nav-long-${theme}-`,
      title: "Long transcript",
    });
    try {
      for (let turn = 0; turn < 4; turn++) {
        await agent.client.sendAgentMessage(agent.agentId, "emit 12 tool agent stream updates");
        await agent.client.waitForFinish(agent.agentId, 30_000);
        await agent.client.sendAgentMessage(
          agent.agentId,
          `long-turn-${turn}: emit 3 coalesced agent stream updates`,
        );
        await agent.client.waitForFinish(agent.agentId, 30_000);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await openAgentRoute(page, { workspaceId: agent.workspaceId, agentId: agent.agentId });
      await expect(modeBadge(page)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("chat-outline-rail").filter({ visible: true })).toBeVisible({
        timeout: 30_000,
      });
      await page.mouse.move(5, 895);
      await toNormal(page);

      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      // No tag overlaps another, and none leaves the window (once placed at their drawn size).
      const misplaced = async () => {
        const boxes = await tagBoxes(page);
        const stacked = boxes.flatMap((a, k) =>
          boxes
            .slice(k + 1)
            .filter(
              (b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
            )
            .map((b) => `${a.label}/${b.label}`),
        );
        const outside = boxes
          .filter((tag) => tag.left < 0 || tag.right > 1440 || tag.top < 0 || tag.bottom > 900)
          .map((tag) => `${tag.label} ${tag.left},${tag.top} ${tag.right},${tag.bottom}`);
        return [...stacked, ...outside];
      };
      await expect.poll(misplaced, { timeout: 5_000 }).toEqual([]);
      const tags = await tagBoxes(page);
      const status = await page.getByTestId("ypaseo-evil-status-line").boundingBox();
      expect(tags.filter((tag) => tag.bottom > (status?.y ?? 0))).toEqual([]);
      await shoot(page, testInfo, `${theme}-hints-long-transcript`);
      await page.keyboard.press("Escape");

      const report = await copyHintDiagnostics(page);
      const hinted = report.candidates.filter((candidate) => candidate.hinted);
      expect(report.scope).toBe("main");
      expect(hinted.length).toBe(tags.length);
      // Not the outline's ticks, not the hover-only copy and rewind buttons under each prompt.
      expect(hinted.filter((c) => c.testId?.startsWith("chat-outline-tick-"))).toEqual([]);
      expect(
        hinted.filter((c) => c.text === "Copy message" || c.testId === "rewind-menu-trigger"),
      ).toEqual([]);
      expect(
        report.candidates.filter((c) => c.testId?.startsWith("chat-outline-tick-")).length,
      ).toBeGreaterThanOrEqual(8);
      // A displaced tag must point back to its own control within three tag heights.
      for (const tag of tags) {
        const candidate = hinted.find((c) => c.label === tag.label);
        expect(candidate?.family).toBe(tag.family);
        const place = candidate?.place;
        expect(place).toBeTruthy();
        if (!place) continue;
        const { target, line } = place;
        if (line) {
          expect(Math.hypot(line.from.x - line.to.x, line.from.y - line.to.y)).toBeLessThanOrEqual(
            54,
          );
          expect(line.to.x).toBeGreaterThanOrEqual(target.left);
          expect(line.to.x).toBeLessThanOrEqual(target.right);
          expect(line.to.y).toBeGreaterThanOrEqual(target.top);
          expect(line.to.y).toBeLessThanOrEqual(target.bottom);
          expect(
            [target.left, target.right].includes(line.to.x) ||
              [target.top, target.bottom].includes(line.to.y),
          ).toBe(true);
        } else {
          expect(place.x).toBeLessThanOrEqual(target.right);
          expect(place.x + place.width).toBeGreaterThanOrEqual(target.left);
          expect(place.y).toBeLessThanOrEqual(target.bottom);
          expect(place.y + 18).toBeGreaterThanOrEqual(target.top);
        }
      }
      // Short labels: the nearest targets get one letter, nothing needs three.
      expect(tags.filter((tag) => tag.label.length === 1).length).toBeGreaterThanOrEqual(6);
      expect(tags.filter((tag) => tag.label.length > 2)).toEqual([]);
    } finally {
      await agent.cleanup();
    }
  });
}

test("evil nav: the sidebar's own buttons have keys", async ({ page }) => {
  await seedStorage(page, "light");
  const { workspace } = await seedTwoWorkspaces(page, "evil-nav-side-keys-");
  try {
    const region = page.getByTestId("ypaseo-evil-region");
    const press = async (...keys: string[]) => {
      for (const key of keys) await page.keyboard.press(key);
    };
    // SPC h m: the help menu.
    await press("Space", "h", "m");
    await expect(page.getByTestId("sidebar-help-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sidebar-help-menu")).toHaveCount(0);
    // SPC t d: the workspace list's display preferences.
    await press("Space", "t", "d");
    await expect(page.getByTestId("sidebar-display-preferences-content")).toBeVisible();
    await page.keyboard.press("Escape");
    // SPC o H: the hosts menu, a stock dialog or menu.
    await toNormal(page);
    await press("Space", "o", "Shift+H");
    await expect(region).toHaveText("dialog");
    await page.keyboard.press("Escape");
    // SPC o P: no plugin item here, and it says so.
    await toNormal(page);
    await press("Space", "o", "Shift+P");
    await expect(feedback(page)).toContainText("plugin");
  } finally {
    await workspace.cleanup();
  }
});

/** Several workspaces in one project; returns their ids in the sidebar's order. */
async function seedManyWorkspaces(page: Page, prefix: string, count: number) {
  const workspace = await seedWorkspace({
    repoPrefix: prefix,
    title: "Step 0",
    repo: { files: [{ path: "notes.md", content: "# Notes\n" }] },
  });
  for (let index = 1; index < count; index++) {
    const created = await workspace.client.createWorkspace({
      source: { kind: "directory", path: workspace.repoPath },
      title: `Step ${index}`,
    });
    expect(created.error).toBeNull();
  }
  return workspace;
}

/** The sidebar's workspace ids, top to bottom. */
async function sidebarOrder(page: Page): Promise<string[]> {
  return page.evaluate((serverId) => {
    const prefix = `sidebar-workspace-row-${serverId}:`;
    return [...document.querySelectorAll<HTMLElement>(`[data-testid^="${prefix}"]`)]
      .filter((row) => row.getClientRects().length > 0)
      .map((row) => (row.dataset.testid ?? "").slice(prefix.length));
  }, getServerId());
}

test("evil nav: C-j and C-k step through workspaces from every region", async ({ page }) => {
  test.setTimeout(180_000);
  await seedStorage(page, "light");
  const workspace = await seedManyWorkspaces(page, "evil-nav-jk-", 9);
  try {
    // A short window, so the sidebar scrolls.
    await page.setViewportSize({ width: 1280, height: 520 });
    await gotoWorkspace(page, workspace.workspaceId);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => (await sidebarOrder(page)).length, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(6);
    await waitForTabBar(page);
    await clickNewChat(page);
    await toNormal(page);
    const shownPath = () => new URL(page.url()).pathname;

    // From an agent tab, C-j walks every workspace and wraps back to the first: that is the order.
    const start = shownPath();
    const routes = [start];
    for (let step = 0; step < 20; step++) {
      const before = shownPath();
      await toNormal(page);
      await page.keyboard.press("Control+j");
      await expect.poll(shownPath, { timeout: 15_000 }).not.toBe(before);
      if (shownPath() === start) break;
      routes.push(shownPath());
    }
    expect(shownPath()).toBe(start);
    expect(routes.length).toBe(9);
    const at = async () => routes.indexOf(shownPath());
    const expectAt = async (index: number) =>
      expect.poll(at, { timeout: 15_000 }).toBe((index + routes.length) % routes.length);

    // C-k steps back and wraps at the top; a count steps several at once.
    await toNormal(page);
    await page.keyboard.press("Control+k");
    let index = routes.length - 1;
    await expectAt(index);
    await toNormal(page);
    await page.keyboard.press("2");
    await page.keyboard.press("Control+j");
    index += 2;
    await expectAt(index);
    await toNormal(page);
    await page.keyboard.press("2");
    await page.keyboard.press("Control+k");
    index -= 2;
    await expectAt(index);
    const order = await sidebarOrder(page);

    // The last row was out of view in the short window: the sidebar scrolled to it.
    const lastId = order.find(
      (id) => buildHostWorkspaceRoute(getServerId(), id) === routes[routes.length - 1],
    );
    expect(lastId).toBeTruthy();
    await expect(sidebarRow(page, lastId ?? "")).toBeInViewport();

    // Held: repeats.
    await toNormal(page);
    await page.keyboard.down("Control");
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.up("j");
    await page.keyboard.up("Control");
    await expect.poll(at, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    index = await at();

    // From the sidebar region.
    await toNormal(page);
    await page.keyboard.press("Alt+1");
    await page.keyboard.press("Control+j");
    await expectAt(++index);

    // From a file tab.
    await toNormal(page);
    await page.keyboard.press("Space");
    await page.keyboard.press("f");
    await page.keyboard.press("t");
    await expect(
      page.getByTestId("file-explorer-tree-scroll").filter({ visible: true }),
    ).toBeVisible({ timeout: 30_000 });
    await openFileFromExplorer(page, "notes.md");
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/file/, { timeout: 30_000 });
    await toNormal(page);
    await page.keyboard.press("Alt+2");
    index = await at();
    await page.keyboard.press("Control+j");
    await expectAt(++index);

    // From Settings.
    await toNormal(page);
    await page.keyboard.press("g");
    await page.keyboard.press("s");
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/^\/settings/);
    await page.keyboard.press("Control+j");
    await expect
      .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
      .toMatch(/\/workspace\//);
  } finally {
    await workspace.cleanup();
  }
});

// --- going somewhere keeps the mode ----------------------------------------------------------

/** A host focus in the shown composer with no key or click before it, as stock gives one late
 * on a cold workspace or after a pick. */
async function hostFocusComposer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const boxes = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="message-input-root"] [data-prompt-editor]',
      ),
    ];
    boxes.find((box) => box.getClientRects().length > 0)?.focus();
  });
}

function shownComposer(page: Page): Locator {
  return page.getByTestId("message-input-root").filter({ visible: true }).first();
}

/** After a move from Normal: still Normal once the place settled, also when the composer takes
 * focus late (after `lateMs`), and that composer is kept selected for `i`. */
async function expectNormalHolds(page: Page, lateMs = 400): Promise<void> {
  await page.waitForTimeout(lateMs);
  await expect(modeBadge(page)).toHaveText("NORMAL");
  await hostFocusComposer(page);
  await expect(modeBadge(page)).toHaveText("NORMAL");
  await expect(shownComposer(page)).toHaveAttribute("data-ypaseo-evil-selected", "true");
}

/** After a move from Insert: Insert in the new place's composer. */
async function expectInsertHolds(page: Page): Promise<void> {
  await expect(modeBadge(page)).toHaveText("INSERT", { timeout: 10_000 });
  await expect(shownComposer(page).locator("[data-prompt-editor]").first()).toBeFocused();
}

/** Opens Paseo's command center (through M-x: with modal keys on, Cmd+K makes a new workspace),
 * and picks a workspace on its Workspaces tab. */
async function pickInCommandCenter(page: Page, title: string): Promise<void> {
  await page.keyboard.press("Alt+x");
  await page.getByTestId("ypaseo-evil-mx-input").fill("Paseo's command center");
  await expect(page.getByTestId("ypaseo-evil-mx-row-stock-command-center")).toBeVisible();
  await page.keyboard.press("Enter");
  const center = page.getByTestId("command-center-panel");
  await expect(center).toBeVisible();
  await expect(center.getByTestId("command-center-input")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(center.getByTestId("command-center-input")).toHaveAttribute(
    "placeholder",
    "Search workspaces...",
  );
  await page.keyboard.type(title);
  await expect(center.getByText(title).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(center).toHaveCount(0);
}

async function activeTab(page: Page): Promise<string | null> {
  return getActiveTabTestId(page);
}

/**
 * A second agent tab in the shown workspace and a chat in the other one; ends in Normal on the
 * first workspace's new tab.
 */
async function addTabs(page: Page, input: { firstRoute: string; otherRoute: string }) {
  const before = await activeTab(page);
  // c is a new agent, a command for typing: its composer enters Insert.
  await page.keyboard.press("c");
  await expect.poll(() => activeTab(page)).not.toBe(before);
  await expect(modeBadge(page)).toHaveText("INSERT", { timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(modeBadge(page)).toHaveText("NORMAL");
  await page.keyboard.press("Control+j");
  await expect(page).toHaveURL(new RegExp(`${input.otherRoute}$`));
  await waitForTabBar(page);
  await clickNewChat(page);
  await expect(shownComposer(page)).toBeVisible({ timeout: 15_000 });
  await toNormal(page);
  await page.keyboard.press("Control+k");
  await expect(page).toHaveURL(new RegExp(`${input.firstRoute}$`));
  await toNormal(page);
}

test("evil nav: going somewhere from Normal stays in Normal", async ({ page }) => {
  await seedStorage(page, "light");
  const { workspace, otherId } = await seedTwoWorkspaces(page, "evil-nav-keep-normal-");
  const firstRoute = buildHostWorkspaceRoute(getServerId(), workspace.workspaceId);
  const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
  try {
    await addTabs(page, { firstRoute, otherRoute });

    // g t to the other tab.
    let tab = await activeTab(page);
    await page.keyboard.press("g");
    await page.keyboard.press("t");
    await expect.poll(() => activeTab(page)).not.toBe(tab);
    await expectNormalHolds(page);

    // Stock's next-tab key (Alt+Shift+] in a browser).
    tab = await activeTab(page);
    await page.keyboard.press("Alt+Shift+BracketRight");
    await expect.poll(() => activeTab(page)).not.toBe(tab);
    await expectNormalHolds(page);

    // C-j and C-k to the other workspace and back; the second time the composer's focus comes
    // late, as on a cold workspace.
    await page.keyboard.press("Control+j");
    await expect(page).toHaveURL(new RegExp(`${otherRoute}$`));
    await expectNormalHolds(page);
    await page.keyboard.press("Control+k");
    await expect(page).toHaveURL(new RegExp(`${firstRoute}$`));
    await expectNormalHolds(page, 2500);

    // A click on a sidebar row.
    await sidebarRow(page, otherId).click();
    await expect(page).toHaveURL(new RegExp(`${otherRoute}$`));
    await expectNormalHolds(page);

    // A pick in Paseo's command center.
    await pickInCommandCenter(page, "Nav one");
    await expect(page).toHaveURL(new RegExp(`${firstRoute}$`));
    await expectNormalHolds(page);

    // i goes into the composer of the place moved to; a click into it does too.
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");
    await expect(shownComposer(page).locator("[data-prompt-editor]").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await shownComposer(page).locator("[data-prompt-editor]").first().click();
    await expect(modeBadge(page)).toHaveText("INSERT");
  } finally {
    await workspace.cleanup();
  }
});

test("evil nav: going somewhere from Insert stays in Insert", async ({ page }) => {
  await seedStorage(page, "light");
  const { workspace, otherId } = await seedTwoWorkspaces(page, "evil-nav-keep-insert-");
  const firstRoute = buildHostWorkspaceRoute(getServerId(), workspace.workspaceId);
  const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
  try {
    await addTabs(page, { firstRoute, otherRoute });
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");

    // Stock's next-tab key from the composer.
    const tab = await activeTab(page);
    await page.keyboard.press("Alt+Shift+BracketRight");
    await expect.poll(() => activeTab(page)).not.toBe(tab);
    await expectInsertHolds(page);

    // A pick in Paseo's command center, opened from the composer.
    await pickInCommandCenter(page, "Nav two");
    await expect(page).toHaveURL(new RegExp(`${otherRoute}$`));
    await expectInsertHolds(page);

    // A click on a sidebar row from the composer.
    await sidebarRow(page, workspace.workspaceId).click();
    await expect(page).toHaveURL(new RegExp(`${firstRoute}$`));
    await expectInsertHolds(page);
  } finally {
    await workspace.cleanup();
  }
});
