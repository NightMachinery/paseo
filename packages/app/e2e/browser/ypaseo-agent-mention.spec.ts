// YPaseo fork: see YPASEO.md. "@@" in the composer lists the main agents and the desk's nodes, and
// inserts the id of the one picked, by touch at a phone's width and by key.
import { expect, test } from "../support/fixtures";
import {
  composerLocator,
  expectComposerText,
  expectComposerVisible,
  selectComposerDraftRange,
} from "../support/helpers/composer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { removeDesk, seedDesk } from "../support/helpers/ypaseo-desk";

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
      await selectComposerDraftRange(page, 4, 4);
      await page.keyboard.type("@@");
      await expect(row).toBeVisible();
      await expect(popover.getByLabel(/^Water the garden, this agent/)).toBeVisible();
      await shoot("mention-phone");
      await row.click();
      await expectComposerText(box, `ask ${kettle.id} please`);
      await expect(popover).toBeHidden();
      // The caret stands behind the id.
      await expect(box).toBeFocused();
      await page.keyboard.type("!");
      await expectComposerText(box, `ask ${kettle.id}! please`);

      // By key: several words narrow the list, and RET picks instead of sending.
      await page.setViewportSize({ width: 1200, height: 900 });
      await box.fill("");
      await page.keyboard.type("tell @@kettle cop");
      await expect(row).toBeVisible();
      await expect(popover.getByLabel(/^Water the garden/)).toHaveCount(0);
      await shoot("mention-wide");
      await page.keyboard.press("Enter");
      await expectComposerText(box, `tell ${kettle.id} `);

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

const AWAY = "22222222-2222-4222-8222-222222222222";

for (const theme of ["light", "dark"] as const) {
  test(`@@ finds agents by folder and by desk node (${theme})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 390, height: 844 });
    const session = await seedMockAgentWorkspace({
      repoPrefix: `kitchen-${theme}-`,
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
      await seedDesk([
        { path: "demo/repairs/coord", state: "waiting on you", age: "2m", agentId: kettle.id },
        { path: "demo/repairs/old", state: "quiet", age: "3d", agentId: kettle.id },
        { path: "demo/travel/lead", state: "active", age: "9m", host: "other", agentId: AWAY },
      ]);
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      const box = composerLocator(page);
      const popover = page.getByTestId("composer-autocomplete-popover");
      const kettleRow = popover.getByLabel(/^Fix the copper kettle/);
      const awayRow = popover.getByLabel(/^demo\/travel\/lead/);

      // One row for an agent and its nodes; a node of an unknown agent has its own.
      await box.fill("");
      await page.keyboard.type("@@");
      await expect(awayRow).toBeVisible();
      await expect(kettleRow).toHaveCount(1);
      await expect(kettleRow).toContainText("waiting on you");
      await expect(kettleRow.getByTestId("autocomplete-note-workspace")).toHaveText("main");
      await shoot("mention-desk");

      // By the folder, which is in no title.
      await page.keyboard.type(`kitchen-${theme}`);
      await expect(kettleRow).toBeVisible();
      await expect(popover.getByLabel(/^Water the garden/)).toBeVisible();
      await expect(awayRow).toHaveCount(0);
      await shoot("mention-folder");

      // By a node.
      await box.fill("");
      await page.keyboard.type("@@repairs");
      await expect(kettleRow.getByTestId("autocomplete-note-desk")).toHaveText(
        "demo/repairs/coord, demo/repairs/old",
      );
      await shoot("mention-node");
      await kettleRow.click();
      await expectComposerText(box, `${kettle.id} `);
      await box.fill("");
      await page.keyboard.type("@@travel");
      await awayRow.click();
      await expectComposerText(box, `${AWAY} `);
      await box.fill("");

      // Settings turn the nodes off; the agents and their folders stay.
      await page.goto("/settings/chat");
      const toggle = page.getByTestId("ypaseo-mention-desk-nodes");
      await toggle.scrollIntoViewIfNeeded();
      await expect(toggle).toBeVisible();
      await shoot("mention-setting");
      await toggle.click();
      await openAgentRoute(page, session);
      await expectComposerVisible(page);
      await box.fill("");
      await page.keyboard.type("@@travel");
      await expect(popover).toContainText("No matching agent");
      await box.fill("");
      await page.keyboard.type(`@@kitchen-${theme}`);
      await expect(kettleRow).toBeVisible();
    } finally {
      await removeDesk();
      await session.cleanup();
    }
  });
}
