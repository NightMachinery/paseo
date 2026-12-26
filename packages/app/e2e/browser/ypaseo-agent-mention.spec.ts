// YPaseo fork: see YPASEO.md. "@@" in the composer lists the main agents and inserts the id of the
// one picked, by touch at a phone's width and by key.
import { expect, test } from "../support/fixtures";
import { composerLocator, expectComposerVisible } from "../support/helpers/composer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

const EVIDENCE_DIR = process.env.YPASEO_EVIDENCE_DIR;

for (const theme of ["light", "dark"] as const) {
  test(`@@ inserts an agent's id (${theme})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 390, height: 844 });
    const session = await seedMockAgentWorkspace({
      repoPrefix: `agent-mention-${theme}-`,
      title: "Water the garden",
    });
    const shoot = (name: string) =>
      page.screenshot({
        path: EVIDENCE_DIR
          ? `${EVIDENCE_DIR}/${name}-${theme}.png`
          : testInfo.outputPath(`${name}.png`),
        animations: "disabled",
      });
    try {
      const kettle = await session.client.createAgent({
        provider: "mock",
        cwd: session.cwd,
        workspaceId: session.workspaceId,
        title: "Fix the copper kettle",
        modeId: "load-test",
        model: "e2e-fast-stream",
      });
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      const box = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      const row = popover.getByLabel(/^Fix the copper kettle/);

      // By touch, in the middle of a sentence.
      await box.fill("ask  please");
      await box.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(4, 4));
      await page.keyboard.type("@@");
      await expect(row).toBeVisible();
      await expect(popover.getByLabel(/^Water the garden, this agent/)).toBeVisible();
      await shoot("mention-phone");
      await row.click();
      await expect(box).toHaveValue(`ask ${kettle.id} please`);
      await expect(popover).toBeHidden();
      // The caret stands behind the id.
      await expect(box).toBeFocused();
      await page.keyboard.type("!");
      await expect(box).toHaveValue(`ask ${kettle.id}! please`);

      // By key: several words narrow the list, and RET picks instead of sending.
      await page.setViewportSize({ width: 1200, height: 900 });
      await box.fill("");
      await page.keyboard.type("tell @@kettle cop");
      await expect(row).toBeVisible();
      await expect(popover.getByLabel(/^Water the garden/)).toHaveCount(0);
      await shoot("mention-wide");
      await page.keyboard.press("Enter");
      await expect(box).toHaveValue(`tell ${kettle.id} `);

      // No match says so; a sentence behind @@ closes the list.
      await box.fill("");
      await page.keyboard.type("@@zebra");
      await expect(popover).toContainText("No matching agent");
      await page.keyboard.type(" crossing");
      await expect(popover).toBeHidden();
    } finally {
      await session.cleanup();
    }
  });
}
