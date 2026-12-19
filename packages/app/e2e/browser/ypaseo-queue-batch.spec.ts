// YPaseo fork: see YPASEO.md (queue-batch-ui).
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { expectComposerVisible } from "../support/helpers/composer";
import {
  queuedRow,
  queuedRows,
  seedAgentWithOpenTurn,
  type AgentWithOpenTurn,
} from "../support/helpers/composer-queue";
import { openAgentRoute } from "../support/helpers/mock-agent";

const BATCH_ONE = "Batch one: summarize the failing tests.";
const OWN = "On its own: rebase onto main first.";
const BATCH_TWO = "Batch two: list the flaky ones.";

/** Copies of the screenshots worth keeping, outside the test output directory. */
const EVIDENCE_DIR = process.env.QUEUE_BATCH_EVIDENCE_DIR;

function batchGroup(page: Page): Locator {
  return page.getByTestId("queue-batch-group");
}

async function queueThree(agent: AgentWithOpenTurn): Promise<void> {
  await agent.client.sendAgentMessage(agent.agentId, BATCH_ONE, {
    activeTurnBehavior: "queue",
    batchable: true,
  });
  await agent.client.sendAgentMessage(agent.agentId, OWN, { activeTurnBehavior: "queue" });
  await agent.client.sendAgentMessage(agent.agentId, BATCH_TWO, {
    activeTurnBehavior: "queue",
    batchable: true,
  });
}

async function rowTexts(page: Page): Promise<string[]> {
  const texts = await queuedRows(page).allInnerTexts();
  return texts.map((text) => [BATCH_ONE, OWN, BATCH_TWO].find((known) => text.includes(known))!);
}

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path });
  if (EVIDENCE_DIR) {
    await mkdir(EVIDENCE_DIR, { recursive: true });
    await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
  }
}

async function shootThemes(page: Page): Promise<void> {
  const sizes = [
    [1280, 800, "wide"],
    [390, 844, "phone"],
  ] as const;
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const [width, height, label] of sizes) {
      await page.setViewportSize({ width, height });
      await expect(batchGroup(page)).toBeVisible();
      await shot(page, `queue-batch-${theme}-${label}`);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 800 });
}

/** The moved message reached the agent alone, and the batch after it, both messages in one prompt. */
async function expectOwnThenBatch(page: Page): Promise<void> {
  const delivered = page.getByTestId("user-message");
  await expect(delivered.filter({ hasText: OWN })).toHaveCount(1, { timeout: 30_000 });
  await expect(delivered.filter({ hasText: BATCH_ONE })).toHaveCount(1, { timeout: 30_000 });
  const batch = delivered.filter({ hasText: BATCH_ONE });
  await expect(batch).toContainText(BATCH_TWO);
  await expect(batch).not.toContainText(OWN);
  const texts = await delivered.allInnerTexts();
  const ownAt = texts.findIndex((text) => text.includes(OWN));
  const batchAt = texts.findIndex((text) => text.includes(BATCH_ONE));
  expect(ownAt).toBeGreaterThanOrEqual(0);
  expect(batchAt).toBeGreaterThan(ownAt);
}

test.describe("Queue batches", () => {
  test("groups the batch, toggles a row into it, and delivers the batch in one turn", async ({
    page,
  }) => {
    const agent = await seedAgentWithOpenTurn({ repoPrefix: "queue-batch-", title: "Queue batch" });
    try {
      await openAgentRoute(page, agent);
      await expectComposerVisible(page);
      await queueThree(agent);

      await test.step("the batchable messages sit together, first, in one frame", async () => {
        await expect(batchGroup(page)).toHaveCount(1);
        await expect(batchGroup(page)).toContainText("Sent together · 2");
        await expect(batchGroup(page).getByRole("listitem")).toHaveCount(2);
        expect(await rowTexts(page)).toEqual([BATCH_ONE, BATCH_TWO, OWN]);
      });

      await test.step("screenshots: light and dark, wide and phone", () => shootThemes(page));

      await test.step("Send with batch puts the row in the batch at once", async () => {
        await queuedRow(page, OWN).getByRole("button", { name: "Send with batch" }).click();
        await expect(batchGroup(page)).toContainText("Sent together · 3");
        await queuedRow(page, OWN).getByRole("button", { name: "Send on its own" }).click();
        await expect(batchGroup(page)).toContainText("Sent together · 2");
        expect(await rowTexts(page)).toEqual([BATCH_ONE, BATCH_TWO, OWN]);
      });

      await test.step("Move up puts the row above the whole batch", async () => {
        await queuedRow(page, OWN).getByRole("button", { name: "Move up", exact: true }).click();
        await expect(queuedRows(page).first()).toContainText(OWN);
        expect(await rowTexts(page)).toEqual([OWN, BATCH_ONE, BATCH_TWO]);
        await shot(page, "queue-batch-moved-up");
      });

      await test.step("the moved row runs first alone, then the batch in one turn", async () => {
        await agent.finishTurn();
        await expectOwnThenBatch(page);
        await expect(queuedRows(page)).toHaveCount(0);
        await shot(page, "queue-batch-delivered");
      });
    } finally {
      await agent.cleanup();
    }
  });
});
