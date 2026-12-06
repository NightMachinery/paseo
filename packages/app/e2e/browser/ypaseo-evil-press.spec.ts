// YPaseo fork: see YPASEO.md. A pointer press on a list row with evil on: the press gives the list
// its region, and that must not scroll the list out from under the pointer. Each press is made the
// way a hand makes it (down, a short hold, up), because Playwright's click() releases in the same
// frame as the press and hides anything that happens a frame later.
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, gotoWorkspace, waitForTabBar } from "../support/helpers/launcher";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { buildHostWorkspaceRoute } from "../../src/utils/host-routes";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

async function seedEvil(page: Page, on: boolean) {
  await page.addInitScript(
    (evilOn) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
      if (evilOn) localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    on ? EVIL_ON : "",
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function ring(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-cursor-ring");
}

/** Backs out of any text box to Normal mode with nothing selected and no cursor. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const text = await modeBadge(page).textContent();
    const cursor = await ring(page).count();
    if (text === "NORMAL" && cursor === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** Presses like a hand: move, down, hold about 80 ms, up. `whileHeld` runs after the hold,
 * before the release. */
async function handPress(
  page: Page,
  target: Locator,
  whileHeld?: () => Promise<void>,
): Promise<void> {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error("press target is not visible");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await whileHeld?.();
  await page.mouse.up();
}

async function seedManyWorkspaces(prefix: string, count: number) {
  const workspace = await seedWorkspace({
    repoPrefix: prefix,
    title: "Press 0",
    repo: { files: [{ path: "notes.md", content: "# Notes\n" }] },
  });
  for (let index = 1; index < count; index++) {
    const created = await workspace.client.createWorkspace({
      source: { kind: "directory", path: workspace.repoPath },
      title: `Press ${index}`,
    });
    expect(created.error).toBeNull();
  }
  return workspace;
}

const ROW_PREFIX = () => `sidebar-workspace-row-${getServerId()}:`;

/** Scrolls the sidebar until the active row is out of view; returns a row fully in view to press,
 * as far from the active row as the view allows. */
async function scrollActiveRowAway(page: Page): Promise<string> {
  const rows = page.locator(`[data-testid^="${ROW_PREFIX()}"]`).filter({ visible: true });
  await expect.poll(() => rows.count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(6);
  const firstBox = await rows.first().boundingBox();
  if (!firstBox) throw new Error("no sidebar row");
  await page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
  const pick = async () =>
    page.evaluate((prefix) => {
      const all = [...document.querySelectorAll<HTMLElement>(`[data-testid^="${prefix}"]`)].filter(
        (row) => row.getClientRects().length > 0,
      );
      const active = all.find((row) => row.getAttribute("aria-selected") === "true");
      let scroller: HTMLElement | null = all[0]?.parentElement ?? null;
      while (scroller) {
        const overflow = getComputedStyle(scroller).overflowY;
        if (
          (overflow === "auto" || overflow === "scroll") &&
          scroller.scrollHeight > scroller.clientHeight
        ) {
          break;
        }
        scroller = scroller.parentElement;
      }
      if (!active || !scroller) return { activeInView: true, scrolls: false, target: "" };
      const view = scroller.getBoundingClientRect();
      const inView = (row: HTMLElement) => {
        const box = row.getBoundingClientRect();
        return box.top >= view.top && box.bottom <= view.bottom;
      };
      const activeBox = active.getBoundingClientRect();
      const activeInView = activeBox.bottom > view.top && activeBox.top < view.bottom;
      const shown = all.filter(inView).filter((row) => row !== active);
      const far = shown.sort(
        (a, b) =>
          Math.abs(b.getBoundingClientRect().top - activeBox.top) -
          Math.abs(a.getBoundingClientRect().top - activeBox.top),
      )[0];
      return {
        activeInView,
        scrolls: true,
        target: far ? (far.dataset.testid ?? "").slice(prefix.length) : "",
      };
    }, ROW_PREFIX());
  for (let step = 0; step < 20; step++) {
    const state = await pick();
    expect(state.scrolls).toBe(true);
    if (!state.activeInView && state.target) return state.target;
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(100);
  }
  throw new Error("the active row stayed in view");
}

for (const evil of [true, false]) {
  test(`evil press (evil ${evil ? "on" : "off"}): a press on a sidebar row opens it, from the main area`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await seedEvil(page, evil);
    const workspace = await seedManyWorkspaces(`evil-press-side-${evil ? "on" : "off"}-`, 8);
    try {
      // A short window, so the sidebar scrolls.
      await page.setViewportSize({ width: 1280, height: 400 });
      await gotoWorkspace(page, workspace.workspaceId);
      await waitForTabBar(page);
      await clickNewChat(page);
      if (evil) {
        await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
        await toNormal(page);
        await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/^main/);
      }
      const startPath = new URL(page.url()).pathname;
      const targetId = await scrollActiveRowAway(page);
      const route = buildHostWorkspaceRoute(getServerId(), targetId);
      expect(route).not.toBe(startPath);

      const target = page.getByTestId(`${ROW_PREFIX()}${targetId}`).filter({ visible: true });
      const before = await target.boundingBox();
      let ringOnRow = !evil;
      await handPress(page, target, async () => {
        if (!evil) return;
        // Held: the sidebar has its region, the cursor sits on the pressed row (so j and k go on
        // from there), and nothing has scrolled. What the opened workspace does with the region
        // afterwards is not this press's business.
        await expect(page.getByTestId("ypaseo-evil-region")).toHaveText("sidebar");
        const ringBox = await ring(page).boundingBox();
        const rowBox = await target.boundingBox();
        ringOnRow = ringBox !== null && rowBox !== null && Math.abs(ringBox.y - rowBox.y) < 4;
      });
      expect(ringOnRow).toBe(true);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toBe(route);
      // The pressed row did not move.
      const after = await target.boundingBox();
      expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2);
    } finally {
      await workspace.cleanup();
    }
  });
}

test("evil press: a press on a file tree row, from the main area, does not scroll the tree", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await seedEvil(page, true);
  const folders = Array.from({ length: 30 }, (_, index) => `dir${String(index).padStart(2, "0")}`);
  const workspace = await seedWorkspace({
    repoPrefix: "evil-press-tree-",
    repo: { files: folders.map((folder) => ({ path: `${folder}/inside.txt`, content: "x\n" })) },
  });
  try {
    await page.setViewportSize({ width: 1280, height: 600 });
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    // SPC f t shows the files; the region stays on the main area.
    await page.keyboard.press("Space");
    await page.keyboard.press("f");
    await page.keyboard.press("t");
    const tree = page.getByTestId("file-explorer-tree-scroll").filter({ visible: true });
    await expect(tree.getByText("dir00", { exact: true })).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/^main/);

    // Scroll the tree well down, then press a folder row in view.
    const treeBox = await tree.boundingBox();
    if (!treeBox) throw new Error("no tree");
    await page.mouse.move(treeBox.x + treeBox.width / 2, treeBox.y + treeBox.height / 2);
    for (let step = 0; step < 5; step++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(80);
    }
    await expect.poll(() => tree.evaluate((node) => node.scrollTop)).toBeGreaterThan(200);
    await page.waitForTimeout(200);
    const scrolled = await tree.evaluate((node) => node.scrollTop);
    const name = await page.evaluate(() => {
      const scroller = [
        ...document.querySelectorAll<HTMLElement>('[data-testid="file-explorer-tree-scroll"]'),
      ].find((node) => node.getClientRects().length > 0);
      const view = scroller?.getBoundingClientRect();
      const rows = [
        ...(scroller?.querySelectorAll<HTMLElement>('[data-testid^="file-explorer-row-"]') ?? []),
      ]
        .filter((row) => /^file-explorer-row-\d+$/.test(row.dataset.testid ?? ""))
        .filter((row) => {
          const box = row.getBoundingClientRect();
          return view !== undefined && box.top >= view.top + 40 && box.bottom <= view.bottom - 40;
        });
      return rows[Math.floor(rows.length / 2)]?.innerText.trim() ?? "";
    });
    expect(name).toMatch(/^dir\d+$/);
    const row = tree
      .locator('[data-testid^="file-explorer-row-"]:not([data-testid$="-name"])')
      .filter({ hasText: new RegExp(`^${name}$`) });
    await handPress(page, row);
    // The press reached the row (the folder opened), the tree stayed put, and the cursor is on it.
    await expect(tree.getByText("inside.txt", { exact: true })).toBeVisible();
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/^explorer/);
    expect(Math.abs((await tree.evaluate((node) => node.scrollTop)) - scrolled)).toBeLessThan(2);
    await expect
      .poll(async () => {
        const ringBox = await ring(page).boundingBox();
        const rowBox = await row.boundingBox();
        return ringBox !== null && rowBox !== null && Math.abs(ringBox.y - rowBox.y) < 4;
      })
      .toBe(true);
  } finally {
    await workspace.cleanup();
  }
});
