// YPaseo fork: see YPASEO.md (Show more). A long sidebar group fills in a few rows at a time and says
// so, instead of freezing until every row is there.
import { expect, test } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { seedWorkspace } from "../support/helpers/seed-client";
import {
  closeSidebarDisplayPreferences,
  openMobileAgentSidebar,
  selectSidebarStatusGrouping,
} from "../support/helpers/sidebar";

const COUNT = 90;

test("Show more counts up while a long group fills in", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 390, height: 844 });
  // Lets the test hold the filling, whose steps are 16 ms timers.
  await page.addInitScript(() => {
    const original = window.setTimeout;
    window.setTimeout = ((run: () => void, delay?: number, ...rest: unknown[]) =>
      original(run, delay === 16 && "holdReveal" in window ? 60_000 : delay, ...rest)) as never;
  });
  const workspace = await seedWorkspace({ repoPrefix: "show-more-" });
  try {
    for (let index = 1; index < COUNT; index += 1) {
      const created = await workspace.client.createWorkspace({
        source: {
          kind: "directory",
          path: workspace.repoPath,
          projectId: workspace.projectId,
        },
        title: `Seedling ${index}`,
      });
      expect(created.error).toBeNull();
    }
    await gotoAppShell(page);
    await openMobileAgentSidebar(page);
    await selectSidebarStatusGrouping(page);
    await closeSidebarDisplayPreferences(page);
    const toggle = page.getByTestId("sidebar-status-group-show-more-done");
    const rows = page
      .getByTestId("sidebar-status-group-rows-done")
      .locator('[data-testid^="sidebar-workspace-row-"]');
    await expect(toggle).toContainText(/Show \d+ more/);
    const collapsed = await rows.count();

    // Every text the row shows from the press on.
    await toggle.evaluate((node) => {
      const texts: string[] = [];
      Object.assign(window, { toggleTexts: texts });
      new MutationObserver(() => texts.push(node.textContent ?? "")).observe(node, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    await toggle.click();
    await expect(toggle).toContainText("Show less");
    await expect(rows).toHaveCount(COUNT);
    const texts = await page.evaluate(
      () => (window as unknown as { toggleTexts: string[] }).toggleTexts,
    );
    expect(texts[0]).toBe(`Loading… ${collapsed} of ${COUNT}`);
    expect(new Set(texts).size).toBeGreaterThan(4);

    await toggle.click();
    await expect(rows).toHaveCount(collapsed);
    await expect(toggle).toContainText(/Show \d+ more/);

    // A press while rows are still coming folds the group again.
    await page.evaluate(() => Object.assign(window, { holdReveal: true }));
    await toggle.click();
    await expect(toggle).toContainText(`Loading… ${collapsed} of ${COUNT}`);
    await toggle.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("loading.png") });
    await toggle.click();
    await expect(toggle).toContainText(/Show \d+ more/);
    await expect(rows).toHaveCount(collapsed);
  } finally {
    await workspace.cleanup();
  }
});
