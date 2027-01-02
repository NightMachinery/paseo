// YPaseo fork: see YPASEO.md. Evil, the modal key layer: modes, the escape ladder, the leader
// with which-key, counts, M-x, panes and workspaces, and stock behaviour with it off (apart from
// the :global keys, M-x and M-RET). Evil is off by default, so the "on" tests seed its persisted
// setting before the app loads.
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import {
  clickNewChat,
  getActiveTabTestId,
  gotoWorkspace,
  waitForTabBar,
} from "../support/helpers/launcher";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import {
  switchWorkspaceViaSidebar,
  waitForWorkspaceInSidebar,
} from "../support/helpers/workspace-ui";
import { buildHostWorkspaceRoute } from "../../src/utils/host-routes";
import { expectComposerText } from "../support/helpers/composer";

type ThemeName = "light" | "dark";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

async function seedStorage(page: Page, options: { evil: boolean; theme: ThemeName }) {
  await page.addInitScript(
    ({ evil, theme, evilOn }) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme }));
      if (evil) {
        localStorage.setItem("ypaseo-evil-settings", evilOn);
      }
    },
    { evil: options.evil, theme: options.theme, evilOn: EVIL_ON },
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function composerRoot(page: Page): Locator {
  return page.getByTestId("message-input-root").filter({ visible: true }).first();
}

function composerInput(page: Page): Locator {
  return composerRoot(page).locator("[data-prompt-editor]").first();
}

function visiblePanes(page: Page): Locator {
  return page.locator('[data-testid^="workspace-pane-"]').filter({ visible: true });
}

/** Where the region line sits: it follows the focused pane. */
async function regionLineLeft(page: Page): Promise<number | null> {
  const box = await page.getByTestId("ypaseo-evil-region-line").boundingBox();
  return box ? Math.round(box.x) : null;
}

/** Backs out of any text box to Normal mode with nothing selected. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const text = await modeBadge(page).textContent();
    const selected = await page.locator('[data-ypaseo-evil-selected="true"]').count();
    if (text === "NORMAL" && selected === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

for (const theme of ["light", "dark"] as const) {
  test(`evil on (${theme}): modes, leader, count and M-x`, async ({ page }, testInfo) => {
    await seedStorage(page, { evil: true, theme });
    const workspace = await seedWorkspace({ repoPrefix: `evil-core-${theme}-` });
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoWorkspace(page, workspace.workspaceId);
      await clickNewChat(page);
      await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });

      // Insert: plain keys type.
      await composerInput(page).click();
      await expect(modeBadge(page)).toHaveText("INSERT");
      await page.keyboard.type("hello j");
      await expectComposerText(composerInput(page), "hello j");
      await shoot(page, testInfo, `${theme}-insert`);

      // The escape ladder: ESC leaves the box selected, i returns to it, ESC ESC clears it.
      await page.keyboard.press("Escape");
      await expect(modeBadge(page)).toHaveText("NORMAL");
      await expect(composerRoot(page)).toHaveAttribute("data-ypaseo-evil-selected", "true");
      await shoot(page, testInfo, `${theme}-normal`);
      await page.keyboard.press("i");
      await expect(modeBadge(page)).toHaveText("INSERT");
      await expect(composerInput(page)).toBeFocused();
      await expectComposerText(composerInput(page), "hello j");
      await page.keyboard.press("Control+[");
      await expect(modeBadge(page)).toHaveText("NORMAL");
      await page.keyboard.press("Escape");
      await expect(page.locator('[data-ypaseo-evil-selected="true"]')).toHaveCount(0);

      // Leader: LEADER at once, which-key after the pause, DEL pops, ESC cancels.
      await page.keyboard.press("Space");
      await expect(modeBadge(page)).toHaveText("LEADER");
      await expect(page.getByTestId("ypaseo-evil-which-key")).toBeVisible();
      await expect(page.getByTestId("ypaseo-evil-which-key").locator(".ev-wk-title")).toHaveText(
        "leader",
      );
      await page.keyboard.press("b");
      await expect(page.getByTestId("ypaseo-evil-pending")).toHaveText("SPC b");
      await page.keyboard.press("Backspace");
      await expect(page.getByTestId("ypaseo-evil-pending")).toHaveText("SPC");
      await expect(page.getByTestId("ypaseo-evil-which-key")).toBeVisible();
      await shoot(page, testInfo, `${theme}-leader`);
      await page.keyboard.press("Escape");
      await expect(modeBadge(page)).toHaveText("NORMAL");
      await expect(page.getByTestId("ypaseo-evil-pending")).toHaveCount(0);
      await expect(page.getByTestId("ypaseo-evil-which-key")).toHaveCount(0);

      // An unknown ending is reported, and its last key does not run.
      await page.keyboard.press("Space");
      await page.keyboard.press("b");
      await page.keyboard.press("q");
      await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("SPC b q is undefined");

      // A count with a pending prefix.
      await page.keyboard.press("3");
      await page.keyboard.press("g");
      await expect(page.getByTestId("ypaseo-evil-pending")).toHaveText("3 g");
      await expect(page.getByTestId("ypaseo-evil-which-key")).toBeVisible();
      await expect(page.getByTestId("ypaseo-evil-which-key").locator(".ev-wk-title")).toHaveText(
        "go",
      );
      await shoot(page, testInfo, `${theme}-count`);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("ypaseo-evil-pending")).toHaveCount(0);

      // M-x by physical key, with nothing leaking into the composer.
      await composerInput(page).click();
      await page.keyboard.press("Alt+x");
      const palette = page.getByTestId("ypaseo-evil-mx");
      await expect(palette).toBeVisible();
      await expect(modeBadge(page)).toHaveText("M-x");
      await page.getByTestId("ypaseo-evil-mx-input").fill("split right");
      await expect(page.getByTestId("ypaseo-evil-mx-row-pane-split-right")).toBeVisible();
      await shoot(page, testInfo, `${theme}-mx`);
      const panesBefore = await visiblePanes(page).count();
      await page.keyboard.press("Enter");
      await expect(palette).toHaveCount(0);
      await expect(visiblePanes(page)).toHaveCount(panesBefore + 1, { timeout: 15_000 });
      await expectComposerText(composerInput(page), "hello j");
    } finally {
      await workspace.cleanup();
    }
  });
}

/** The test ids of the shown tab bar's tabs, left to right. */
function paneTabTestIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid^="workspace-tab-"]:not([data-testid^="workspace-tab-context-"])[aria-selected]',
      ),
    ]
      .filter((tab) => tab.getClientRects().length > 0)
      .map((tab) => tab.dataset.testid ?? ""),
  );
}

test("evil on: counts, tabs, panes and workspaces", async ({ page }) => {
  await seedStorage(page, { evil: true, theme: "light" });
  const workspace = await seedWorkspace({ repoPrefix: "evil-core-panes-", title: "Evil one" });
  try {
    // A second workspace in the same project, both listed in the sidebar, for J.
    const created = await workspace.client.createWorkspace({
      source: { kind: "directory", path: workspace.repoPath },
      title: "Evil two",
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
    await clickNewChat(page);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);

    // 3j: the count echoes, then the command consumes it.
    await page.keyboard.press("3");
    await expect(page.getByTestId("ypaseo-evil-pending")).toHaveText("3");
    await page.keyboard.press("j");
    await expect(page.getByTestId("ypaseo-evil-pending")).toHaveCount(0);
    await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveCount(0);

    // g t moves to the next tab.
    const firstTab = await getActiveTabTestId(page);
    await page.keyboard.press("g");
    await page.keyboard.press("t");
    await expect.poll(() => getActiveTabTestId(page)).not.toBe(firstTab);

    // A count on g t goes to that tab of the pane, as in Vim: 2gt the second, 9gt (past the
    // end) the last with a word on how many there are; g t alone still goes to the next one.
    const tabs = await paneTabTestIds(page);
    expect(tabs.length).toBeGreaterThanOrEqual(2);
    expect(tabs.length).toBeLessThan(9);
    await toNormal(page);
    await page.keyboard.type("2gt");
    await expect.poll(() => getActiveTabTestId(page)).toBe(tabs[1]);
    await toNormal(page);
    await page.keyboard.type("9gt");
    await expect.poll(() => getActiveTabTestId(page)).toBe(tabs.at(-1));
    await expect(page.getByTestId("ypaseo-evil-feedback")).toContainText(
      `Only ${tabs.length} tabs: went to the last`,
    );
    await toNormal(page);
    await page.keyboard.type("gt");
    await expect.poll(() => getActiveTabTestId(page)).toBe(tabs[0]);

    // SPC w v splits; C-w h and C-w l move between the panes.
    await toNormal(page);
    const panesBefore = await visiblePanes(page).count();
    await page.keyboard.press("Space");
    await page.keyboard.press("w");
    await page.keyboard.press("v");
    await expect(visiblePanes(page)).toHaveCount(panesBefore + 1, { timeout: 15_000 });
    await toNormal(page);
    await page.keyboard.press("Control+w");
    await page.keyboard.press("h");
    await expect.poll(() => regionLineLeft(page)).not.toBe(null);
    const left = await regionLineLeft(page);
    // Focusing a pane focuses its composer (stock), which is Insert: back out first.
    await toNormal(page);
    await page.keyboard.press("Control+w");
    await page.keyboard.press("l");
    await expect.poll(() => regionLineLeft(page)).toBeGreaterThan(left ?? 0);
    await toNormal(page);
    await page.keyboard.press("Control+w");
    await page.keyboard.press("h");
    await expect.poll(() => regionLineLeft(page)).toBe(left);

    // C-j switches workspace.
    await toNormal(page);
    await page.keyboard.press("Control+j");
    const otherRoute = buildHostWorkspaceRoute(getServerId(), otherId);
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(otherRoute);
  } finally {
    await workspace.cleanup();
  }
});

test("evil on: a half-typed stock sequence keeps its next key in Normal mode", async ({ page }) => {
  await seedStorage(page, { evil: true, theme: "light" });
  await page.addInitScript(() => {
    localStorage.setItem(
      "@paseo:keyboard-shortcut-overrides",
      JSON.stringify({
        "command-center-toggle-cmd-k-mac": "Cmd+K J",
        "command-center-toggle-ctrl-k-non-mac": "Ctrl+K J",
      }),
    );
  });
  const workspace = await seedWorkspace({ repoPrefix: "evil-core-sequence-" });
  try {
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+K" : "Control+K");
    await page.keyboard.press("j");
    await expect(page.getByTestId("command-center-panel")).toBeVisible({ timeout: 10_000 });
  } finally {
    await workspace.cleanup();
  }
});

test("evil on: M-DEL in the composer deletes backward as in Doom, and undo restores it", async ({
  page,
}) => {
  await seedStorage(page, { evil: true, theme: "light" });
  const workspace = await seedWorkspace({ repoPrefix: "evil-core-kill-" });
  try {
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    const box = composerInput(page);
    await box.click();
    await page.keyboard.type("one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("foo.bar   ");
    await expectComposerText(box, "one\nfoo.bar   ");
    // The blanks, then the word, then the punctuation, then the line break.
    for (const left of ["one\nfoo.bar", "one\nfoo.", "one\nfoo", "one\n", "one"]) {
      await page.keyboard.press("Alt+Backspace");
      await expectComposerText(box, left);
    }
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Z" : "Control+Z");
    await expectComposerText(box, "one\n");
  } finally {
    await workspace.cleanup();
  }
});

test("evil off by default: stock keys and the global keys, letters do nothing, the toggle turns it on", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
  });
  const workspace = await seedWorkspace({ repoPrefix: "evil-core-off-" });
  try {
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(page.getByTestId("ypaseo-evil-status-line")).toHaveCount(0);

    // A plain letter outside a text box does nothing.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const url = page.url();
    await page.keyboard.press("J");
    await page.keyboard.press("Space");
    expect(page.url()).toBe(url);
    await expect(page.getByTestId("ypaseo-evil-which-key")).toHaveCount(0);

    // The :global keys stay: M-x opens evil's palette from the composer, where Option+X would
    // type a character, and ESC gives the composer back as it was.
    const mx = page.getByTestId("ypaseo-evil-mx");
    await composerInput(page).click();
    await page.keyboard.type("hello");
    await page.keyboard.press("Alt+x");
    await expect(mx).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(mx).toHaveCount(0);
    await expect(composerInput(page)).toBeFocused();
    await page.keyboard.type("!");
    await expectComposerText(composerInput(page), "hello!");
    // M-RET opens the workspace switcher, from the composer too.
    await page.keyboard.press("Alt+Enter");
    await expect(mx).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(mx).toHaveCount(0);
    await expectComposerText(composerInput(page), "hello!");
    // A command M-x runs works with modal keys off: split the pane.
    await expect(visiblePanes(page)).toHaveCount(1);
    await page.keyboard.press("Alt+x");
    await page.getByTestId("ypaseo-evil-mx-input").fill("split right");
    await page.keyboard.press("Enter");
    await expect(mx).toHaveCount(0);
    await expect(visiblePanes(page)).toHaveCount(2);
    // Still no status line, and plain keys stay stock's.
    await expect(page.getByTestId("ypaseo-evil-status-line")).toHaveCount(0);

    // A stock shortcut works, and the command center offers the toggle.
    await page.keyboard.press("ControlOrMeta+k");
    const panel = page.getByTestId("command-center-panel");
    await expect(panel).toBeVisible();
    await panel.getByTestId("command-center-input").fill("modal keys");
    await panel.getByText("Toggle modal keys").first().click();
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 15_000 });
  } finally {
    await workspace.cleanup();
  }
});

test("evil on: images and files pasted in Normal mode are attached", async ({ page, context }) => {
  await seedStorage(page, { evil: true, theme: "dark" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const workspace = await seedWorkspace({ repoPrefix: "evil-paste-" });
  try {
    await gotoWorkspace(page, workspace.workspaceId);
    await waitForTabBar(page);
    await clickNewChat(page);
    await expect(composerInput(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);

    await test.step("an image, with the real Cmd+V", async () => {
      await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        canvas.getContext("2d")?.fillRect(4, 4, 16, 16);
        const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": image! })]);
      });
      await page.keyboard.press("ControlOrMeta+v");
      await expect(page.getByTestId("composer-image-attachment-pill")).toHaveCount(1);
      await expect(modeBadge(page)).toHaveText("NORMAL");
    });

    await test.step("a file", async () => {
      await page.evaluate(() => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "notes.md");
        clipboardData.items.add(new File(["# Notes"], "notes.md", { type: "text/markdown" }));
        document.body.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
        );
      });
      await expect(page.getByTestId("composer-file-attachment-pill")).toContainText("notes.md");
      await expectComposerText(composerInput(page), "");
      await expect(modeBadge(page)).toHaveText("NORMAL");
    });
  } finally {
    await workspace.cleanup();
  }
});
