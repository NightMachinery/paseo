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
import { clickNewChat, gotoWorkspace, waitForTabBar } from "../support/helpers/launcher";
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
      // f labels what can be clicked; a label clicks a sidebar row.
      await page.keyboard.press("f");
      await expect(modeBadge(page)).toHaveText("HINTS");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      await shoot(page, testInfo, `${theme}-hints`);
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, otherId)));
      await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);
      const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(otherRoute);

      // ...and a toolbar button.
      await toNormal(page);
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
      await page.keyboard.press("a");
      await page.keyboard.press("Backspace");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // y f copies a target's text and says what it copied.
      await page.keyboard.press("y");
      await page.keyboard.press("f");
      await typeLabel(page, await hintLabelFor(page, sidebarRow(page, workspace.workspaceId)));
      await expect(feedback(page)).toContainText("Copied");

      // F opens a row's context menu; hints in an open menu label only its items.
      await page.keyboard.press("F");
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

      // RET opens the row under the cursor.
      const otherBox = await sidebarRow(page, otherId).boundingBox();
      for (let step = 0; step < 6; step++) {
        const box = await ring(page).boundingBox();
        if (Math.abs((box?.y ?? 0) - (otherBox?.y ?? 0)) < 4) break;
        await page.keyboard.press("j");
      }
      await expectRingOn(page, sidebarRow(page, otherId));
      await shoot(page, testInfo, `${theme}-cursor-sidebar`);
      await page.keyboard.press("Enter");
      const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(otherRoute);

      // ESC clears the cursor.
      await expect(ring(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(ring(page)).toHaveCount(0);
      await expect(position).toHaveCount(0);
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
