// YPaseo fork: see YPASEO.md ("Follow a reply"). A chat that stands still once a reply's first line
// is at the top: while the reply arrives, when it is opened later, and set from its menu and by key.
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { readScrollMetrics } from "../support/helpers/agent-bottom-anchor";
import { expectComposerVisible, submitMessageWithButton } from "../support/helpers/composer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

const EVIDENCE_DIR = process.env.YPASEO_SPEECH_EVIDENCE_DIR;
const PARAGRAPHS = 24;
const REPLY = Array.from(
  { length: PARAGRAPHS },
  (_, index) =>
    `Step ${index + 1}. Put the bread in the oven and wait until the crust is brown and hard.`,
).join("\n\n");

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

const chat = (page: Page) => page.locator('[data-testid="agent-chat-scroll"]:visible').first();

/** How far the first line of the last reply is from the top of the chat. */
const lastReplyTop = (page: Page) =>
  chat(page).evaluate((scroll) => {
    const firsts = [...scroll.querySelectorAll("[data-history-row-id]")].filter((row) =>
      row.textContent?.includes("Step 1."),
    );
    const last = firsts.at(-1);
    return last
      ? Math.round(last.getBoundingClientRect().top - scroll.getBoundingClientRect().top)
      : null;
  });
const offTop = async (page: Page) => Math.abs((await lastReplyTop(page)) ?? Infinity);
const lastParagraph = (page: Page) =>
  chat(page).getByText(`Step ${PARAGRAPHS}.`, { exact: false }).last();
const distanceFromEnd = async (page: Page) => (await readScrollMetrics(page)).distanceFromBottom;

for (const phone of [false, true]) {
  const size = phone ? "phone" : "desktop";
  test(`a chat stops at a reply's first line on the ${size}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await page.addInitScript(() =>
      localStorage.setItem(
        "ypaseo-evil-settings",
        JSON.stringify({ state: { enabled: true }, version: 0 }),
      ),
    );
    const agent = await seedMockAgentWorkspace({
      repoPrefix: "follow-reply-",
      title: "Baking",
      featureValues: {
        mockStreamingAssistantResponse: REPLY,
        mockStreamingAssistantIntervalMs: 15,
      },
    });
    const label = async () =>
      (await agent.client.fetchAgent({ agentId: agent.agentId }))?.agent.labels[
        "ypaseo.follow-reply"
      ];
    const row = (value: string) => page.getByTestId(`follow-reply-${value}`);
    try {
      await openAgentRoute(page, agent);
      await expectComposerVisible(page);

      await test.step("without the setting it goes to the end", async () => {
        await submitMessageWithButton(page, "How do I bake it?");
        await agent.client.waitForFinish(agent.agentId, 60_000);
        await expect(lastParagraph(page)).toBeInViewport({ timeout: 20_000 });
        await expect.poll(() => distanceFromEnd(page)).toBeLessThanOrEqual(2);
      });

      await test.step("switched on from the menu, the view stays", async () => {
        if (phone) {
          await page.getByTestId("workspace-tab-switcher-trigger").click();
          const base = `workspace-tab-menu-agent_${agent.agentId}`;
          await page.getByTestId(`${base}-trigger`).click();
          await page.getByTestId(`${base}-follow-reply`).click();
        } else {
          await chat(page).click();
          for (let i = 0; i < 4; i++) {
            if ((await page.getByTestId("ypaseo-evil-mode").textContent()) === "NORMAL") break;
            await page.keyboard.press("Escape");
          }
          await page.keyboard.press(",");
          await page.keyboard.press("f");
        }
        await expect(row("end")).toHaveAttribute("aria-checked", "true");
        await row("start").click();
        await expect(row("start")).toHaveAttribute("aria-checked", "true");
        await shot(page, `follow-reply-${size}-sheet`);
        expect(await label()).toBe("start");
        await page.reload();
        await expectComposerVisible(page);
        await expect(lastParagraph(page)).toBeInViewport({ timeout: 20_000 });
      });

      await test.step("a new reply moves the view to its first line, and no further", async () => {
        await submitMessageWithButton(page, "And the second one?");
        await expect
          .poll(() => offTop(page), { intervals: [50], timeout: 30_000 })
          .toBeLessThanOrEqual(1);
        await agent.client.waitForFinish(agent.agentId, 60_000);
        await expect(lastParagraph(page)).toBeAttached();
        await page.waitForTimeout(500);
        expect(await offTop(page)).toBeLessThanOrEqual(1);
        expect(await distanceFromEnd(page)).toBeGreaterThan(200);
        await shot(page, `follow-reply-${size}-stopped`);
      });

      await test.step("a reply that came meanwhile opens at its first line", async () => {
        await page.getByRole("button", { name: "Scroll to bottom" }).click();
        await expect.poll(() => distanceFromEnd(page)).toBeLessThanOrEqual(2);
        await page.waitForTimeout(800);
        await page.goto("about:blank");
        await agent.client.sendAgentMessage(agent.agentId, "And the third one?");
        await agent.client.waitForFinish(agent.agentId, 60_000);
        await openAgentRoute(page, agent);
        await expectComposerVisible(page);
        await expect.poll(() => offTop(page), { timeout: 20_000 }).toBeLessThanOrEqual(1);
        await page.waitForTimeout(1000);
        expect(await offTop(page)).toBeLessThanOrEqual(1);
        await shot(page, `follow-reply-${size}-opened`);
      });

      await test.step("a question below shows on the round button", async () => {
        const mark = page.getByTestId("scroll-to-bottom-request");
        await expect(page.getByTestId("scroll-to-bottom-button")).toBeVisible();
        await expect(mark).toHaveCount(0);
        await agent.client.sendAgentMessage(agent.agentId, "Emit synthetic questions.");
        await expect(mark).toBeVisible({ timeout: 20_000 });
        expect(await distanceFromEnd(page)).toBeGreaterThan(200);
        await shot(page, `follow-reply-${size}-question-below`);
        await page
          .getByRole("button", { name: /^Scroll to bottom.*waits for your answer/ })
          .click();
        await expect.poll(() => distanceFromEnd(page)).toBeLessThanOrEqual(2);
        await expect(mark).toHaveCount(0);
        await shot(page, `follow-reply-${size}-question-shown`);
      });
    } finally {
      await agent.cleanup();
    }
  });
}
