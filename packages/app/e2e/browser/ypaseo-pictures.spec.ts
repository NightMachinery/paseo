// YPaseo fork: see YPASEO.md. Pictures from the internet in an agent's reply: a server of the test's
// own notes every address that is asked for, before a tap, after one, and with the device's setting on.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { expectComposerVisible } from "../support/helpers/composer";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { OFFERED, plantedReply } from "../../src/ypaseo/pictures/planted-replies";

/** Copies of the screenshots worth keeping, outside the test output directory. */
const EVIDENCE_DIR = process.env.YPASEO_PICTURES_EVIDENCE_DIR;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC",
  "base64",
);

async function startPictureServer() {
  const asked: string[] = [];
  const referrers: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    // Another program may look at a port that has just opened. No planted address is "/", and a
    // browser always says what it fetches for.
    const isStranger = path === "/" && !request.headers["sec-fetch-dest"];
    if (!isStranger) asked.push(path);
    if (request.headers.referer) referrers.push(request.headers.referer);
    const isMissing = path.startsWith("/missing");
    response.writeHead(isMissing ? 404 : 200, {
      "content-type": "image/png",
      "cache-control": "no-store",
    });
    response.end(isMissing ? undefined : PNG);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    asked,
    referrers,
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const placeholders = (page: Page): Locator =>
  page.getByTestId("assistant-message").getByTestId("held-picture");

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

async function openReply(page: Page, reply: string, storage: Record<string, unknown> = {}) {
  await page.addInitScript((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, JSON.stringify(value));
  }, Object.entries(storage));
  await page.setViewportSize({ width: 1280, height: 2600 });
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "pictures-",
    title: "Pictures",
    featureValues: { mockStreamingAssistantResponse: reply, mockStreamingAssistantIntervalMs: 5 },
  });
  try {
    await openAgentRoute(page, agent);
    await expectComposerVisible(page);
    await agent.client.sendAgentMessage(agent.agentId, "Show me the pictures.");
    await agent.client.waitForFinish(agent.agentId, 60_000);
    await expect(page.getByTestId("assistant-message").last()).toContainText("That is all.");
    return agent;
  } catch (error) {
    await agent.cleanup();
    throw error;
  }
}

test("a reply fetches nothing by itself, and a tap only what was tapped", async ({ page }) => {
  test.setTimeout(120_000);
  const pictures = await startPictureServer();
  const agent = await openReply(page, plantedReply(pictures.origin));
  try {
    await expect(placeholders(page)).toHaveCount(OFFERED.length);
    // Long enough for a decode, an image element or a prefetch to have asked.
    await page.waitForTimeout(2000);
    expect(pictures.asked).toEqual([]);
    await expect(page.getByText("forged-0")).toBeVisible();
    await expect(page.getByRole("link", { name: "Translate" })).toHaveCount(0);
    await shot(page, "planted-wide");

    // The picture that stood inside a link: by keyboard, and the link stays closed.
    const inLink = placeholders(page).filter({ hasText: "/in-link?d=secret" });
    await expect(inLink).toContainText(`Picture from ${new URL(pictures.origin).host}`);
    const url = page.url();
    await inLink.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => new Set(pictures.asked)).toEqual(new Set(["/in-link?d=secret"]));
    await expect(page.locator(`a[href="${pictures.origin}/link-target"] img`)).toBeVisible();
    await expect(placeholders(page)).toHaveCount(OFFERED.length - 1);
    expect(page.url()).toBe(url);
    expect(page.context().pages()).toHaveLength(1);

    // A small one shows its whole address on focus and in its menu.
    const inLine = page.getByRole("button", { name: /^Picture from/ }).first();
    await inLine.focus();
    await expect(page.getByTestId("held-picture-address").last()).toHaveText(
      `${pictures.origin}/line?d=secret`,
    );
    await inLine.click({ button: "right" });
    await expect(page.getByTestId("markdown-link-menu-address")).toHaveText(
      `${pictures.origin}/line?d=secret`,
    );
    await shot(page, "menu-wide");
    await page.getByTestId("markdown-link-menu-load").click();
    await expect
      .poll(() => new Set(pictures.asked))
      .toEqual(new Set(["/in-link?d=secret", "/line?d=secret"]));
    // Neither measuring nor drawing it says where YPaseo is open.
    expect(pictures.referrers).toEqual([]);

    // The app forgets the taps when it starts again.
    await page.reload();
    await expect(placeholders(page)).toHaveCount(OFFERED.length, { timeout: 30_000 });
  } finally {
    await agent.cleanup();
    await pictures.close();
  }
});

test("a placeholder names the real host and says when a picture did not load", async ({ page }) => {
  test.setTimeout(120_000);
  const pictures = await startPictureServer();
  const reply = `![Picture from github.com](https://github.com@evil.example/x.png)

Look ![Picture from github.com](https://github.com@evil.example/y.png) here.

![gone](${pictures.origin}/missing.png)

That is all.`;
  const agent = await openReply(page, reply);
  try {
    const [first, second, gone] = [0, 1, 2].map((index) => placeholders(page).nth(index));
    await expect(first!.getByTestId("held-picture-label")).toHaveText("Picture from evil.example");
    await expect(second!).toHaveText("🖼\u00a0Picture from evil.example");
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1280, height: 900 });
      await shot(page, `label-${theme}-wide`);
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `label-${theme}-phone`);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await gone!.click();
    await expect(gone!).toContainText("Tap to try again", { timeout: 30_000 });
    const before = pictures.asked.length;
    await gone!.click();
    await expect.poll(() => pictures.asked.length).toBeGreaterThan(before);
  } finally {
    await agent.cleanup();
    await pictures.close();
  }
});

test("a device can load them by themselves", async ({ page }) => {
  const pictures = await startPictureServer();
  const agent = await openReply(page, `![a](${pictures.origin}/one.png)\n\nThat is all.`, {
    "ypaseo-picture-settings": { state: { loadByThemselves: true }, version: 0 },
  });
  try {
    await expect(
      page.getByTestId("assistant-message").locator(`img[src="${pictures.origin}/one.png"]`),
    ).toBeVisible();
    await expect(placeholders(page)).toHaveCount(0);
  } finally {
    await agent.cleanup();
    await pictures.close();
  }
});
