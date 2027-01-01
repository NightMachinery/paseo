// YPaseo fork: see YPASEO.md (old recordings). The recordings of a Codex chat in the context meter.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import {
  hoverContextWindowMeter,
  leaveContextWindowMeter,
  openAgent,
  pressContextWindowMeter,
  qaScreenshot,
  seedAgentWithContextWindow,
} from "../support/helpers/context-window";
import { daemonWsRoutePattern } from "../support/helpers/daemon-port";

const USED = '"contextWindowUsedTokens":32000';
const CONTEXT = "Context window 25% used";

/** The host says that its chats hold this much sound. Only real Codex chats do. */
async function withRecordings(page: Page, audioSeconds: number): Promise<void> {
  await page.routeWebSocket(daemonWsRoutePattern(), (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      const text = typeof message === "string" ? message : message.toString();
      ws.send(
        text.includes(USED)
          ? text.replaceAll(USED, `${USED},"audioSeconds":${audioSeconds}`)
          : message,
      );
    });
  });
}

test.describe("Recordings in the context meter", () => {
  test.describe.configure({ timeout: 120_000 });

  test("the meter shows how much sound a chat holds", async ({ page }) => {
    const agent = await seedAgentWithContextWindow();
    try {
      await withRecordings(page, 809);
      await openAgent(page, agent);
      const amount = "Recordings: 13:29 of 22:48 min, 9:19 left";
      const name = `${CONTEXT}. ${amount}`;
      const meter = page.getByRole("img", { name, exact: true });
      await expect(meter.locator("circle")).toHaveCount(4);
      const card = await hoverContextWindowMeter(page, name);
      await expect(card).toContainText(amount);
      await expect(card).toContainText("Then all but the last 7 minutes become text.");
      await qaScreenshot(page, "sound-wide");
      await leaveContextWindowMeter(page);

      await page.setViewportSize({ width: 390, height: 844 });
      const sheet = await pressContextWindowMeter(page, name);
      await expect(sheet).toContainText(amount);
      await qaScreenshot(page, "sound-phone");
    } finally {
      await agent.cleanup();
    }
  });

  test("a chat without recordings looks as before", async ({ page }) => {
    const agent = await seedAgentWithContextWindow();
    try {
      await openAgent(page, agent);
      const meter = page.getByRole("img", { name: CONTEXT, exact: true });
      await expect(meter.locator("circle")).toHaveCount(2);
      const card = await hoverContextWindowMeter(page);
      await expect(card).not.toContainText("Recordings");
    } finally {
      await agent.cleanup();
    }
  });
});
