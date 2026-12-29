import { expect, type Page } from "@playwright/test";
import { test } from "../support/fixtures";
import { readScrollMetrics } from "../support/helpers/agent-bottom-anchor";
import {
  expectTimelinePromptVisible,
  openAgentTimeline,
  seedLongMockAgentTimeline,
} from "../support/helpers/timeline-pagination";

// "Reading place" in YPASEO.md: a chat reopens where it was read. A reload unmounts everything,
// as a phone does with a chat it leaves.
const chat = (page: Page) => page.locator('[data-testid="agent-chat-scroll"]:visible').first();

/** The first prompt on screen and its distance from the top of the chat. */
async function readPlace(page: Page): Promise<{ prompt: string; top: number } | null> {
  return chat(page).evaluate((scroll) => {
    const top = scroll.getBoundingClientRect().top;
    for (const row of scroll.querySelectorAll("[data-history-row-id]")) {
      const prompt = /timeline-pagination-turn-\d+(?=:)/.exec(row.textContent ?? "")?.[0];
      const distance = row.getBoundingClientRect().top - top;
      if (prompt && distance >= 0) return { prompt, top: distance };
    }
    return null;
  });
}

async function scrollUp(page: Page, pixels: number): Promise<void> {
  await chat(page).hover();
  for (let left = pixels; left > 0; left -= 400) {
    await page.mouse.wheel(0, -Math.min(400, left));
    await page.waitForTimeout(60);
  }
}

/** Where the chat stands once it no longer moves. */
async function settledPlace(page: Page) {
  let previous = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await readPlace(page));
        const same = now === previous && now !== "null";
        previous = now;
        return same;
      },
      { intervals: [400], timeout: 20_000 },
    )
    .toBe(true);
  return JSON.parse(previous) as { prompt: string; top: number };
}

for (const viewport of [
  { width: 390, height: 700 },
  { width: 1200, height: 800 },
]) {
  test(`a chat reopens where it was read, at ${viewport.width} px`, async ({ page }) => {
    test.setTimeout(240_000);
    const agent = await seedLongMockAgentTimeline({ turns: 34 });
    try {
      await page.setViewportSize(viewport);
      await openAgentTimeline(page, agent);
      await expectTimelinePromptVisible(page, agent.newestPrompt);

      await test.step("a little up, while the agent writes on", async () => {
        await scrollUp(page, 900);
        const left = await settledPlace(page);
        await page.waitForTimeout(800);
        await page.goto("about:blank");
        await agent.client.sendAgentMessage(agent.agentId, "One more: emit 1 coalesced update");
        await agent.client.waitForFinish(agent.agentId, 20_000);
        await openAgentTimeline(page, agent);
        await expect
          .poll(async () => (await readPlace(page))?.prompt, { timeout: 20_000 })
          .toBe(left.prompt);
        const back = await settledPlace(page);
        expect(back.prompt).toBe(left.prompt);
        expect(Math.abs(back.top - left.top)).toBeLessThanOrEqual(2);
      });

      await test.step("far up, in history that a reload does not load", async () => {
        await expect
          .poll(
            async () => {
              await scrollUp(page, 1600);
              return Number((await readPlace(page))?.prompt.split("-").at(-1) ?? 99);
            },
            { timeout: 60_000 },
          )
          .toBeLessThan(6);
        const left = await settledPlace(page);
        await page.waitForTimeout(800);
        await page.reload();
        await expect
          .poll(async () => (await readPlace(page))?.prompt, { timeout: 20_000 })
          .toBe(left.prompt);
        const back = await settledPlace(page);
        expect(Math.abs(back.top - left.top)).toBeLessThanOrEqual(2);
      });

      await test.step("at the end, it opens at the end", async () => {
        await page.getByTestId("scroll-to-bottom-button").first().click();
        await expect
          .poll(async () => (await readScrollMetrics(page)).distanceFromBottom)
          .toBeLessThanOrEqual(2);
        await page.waitForTimeout(800);
        await page.reload();
        await expectTimelinePromptVisible(page, "One more: emit 1 coalesced update");
        await expect
          .poll(async () => (await readScrollMetrics(page)).distanceFromBottom)
          .toBeLessThanOrEqual(2);
      });
    } finally {
      await agent.cleanup();
    }
  });
}
