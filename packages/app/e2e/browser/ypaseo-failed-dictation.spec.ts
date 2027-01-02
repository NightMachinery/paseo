// YPaseo fork: see YPASEO.md. A dictation that fails stays in the message until it works or is removed.
import { expect, test, type Page } from "../support/fixtures";
import {
  composerLocator,
  expectComposerText,
  expectComposerVisible,
  readComposerText,
} from "../support/helpers/composer";
import {
  installDictationTranscriptHarness,
  installSyntheticMicrophone,
} from "../support/helpers/dictation";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

const EVIDENCE = process.env.YPASEO_DICTATION_EVIDENCE_DIR;
const MARK = /\[voice [a-z0-9]+ \d+:\d\d, failed\]/;
const FAILED = { error: "The speech service did not answer" };

async function open(page: Page, answers: (string | { error: string })[]) {
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "failed-dictation-",
    title: "Failed dictation",
  });
  await installSyntheticMicrophone(page);
  const harness = await installDictationTranscriptHarness(page, answers);
  await openAgentRoute(page, agent);
  await expectComposerVisible(page);
  return {
    agent,
    dictate: async () => {
      await page.getByRole("button", { name: "Start dictation" }).click();
      await harness.waitForAudio();
      await page.waitForTimeout(1200);
      await page.getByRole("button", { name: "Insert transcription", exact: true }).click();
    },
  };
}

const pills = (page: Page) => page.getByTestId("failed-dictation");
const shoot = async (page: Page, name: string) => {
  if (EVIDENCE) await page.screenshot({ path: `${EVIDENCE}/${name}.png` });
};

test.describe("A failed dictation", () => {
  test.describe.configure({ timeout: 240_000 });

  test("keeps its place in the message until a retry gives its words", async ({ page }) => {
    const { agent, dictate } = await open(page, [FAILED, FAILED, "the red one"]);
    const composer = composerLocator(page);
    try {
      await composer.fill("Please take");
      await dictate();
      await expectComposerText(composer, MARK);
      expect(await readComposerText(composer)).toMatch(/^Please take \[voice .+, failed\] $/);
      await expect(pills(page)).toHaveCount(1);
      await expect(pills(page)).toContainText(FAILED.error);
      await shoot(page, "failed");

      await composer.press("End");
      await composer.pressSequentially("and stop.");
      await page.waitForTimeout(1500);
      await page.reload();
      await expectComposerText(composer, MARK, { timeout: 30_000 });
      await expect(pills(page)).toContainText(FAILED.error);

      const retry = page.getByTestId("failed-dictation-retry");
      await retry.click();
      await expect(retry).toBeEnabled();
      await expectComposerText(composer, MARK);
      await retry.click();
      await expectComposerText(
        composer,
        "Please take\n```speech-to-text\nthe red one\n```\nand stop.",
      );
      await expect(pills(page)).toHaveCount(0);
    } finally {
      await agent.cleanup();
    }
  });

  test("goes whole, and is not left out of a message unasked", async ({ page }) => {
    const { agent, dictate } = await open(page, [FAILED, FAILED]);
    const composer = composerLocator(page);
    try {
      await composer.fill("One");
      await dictate();
      await expect(pills(page)).toHaveCount(1);
      await composer.press("End");
      await composer.press("Backspace");
      await composer.press("Backspace");
      await expectComposerText(composer, "One ");
      await expect(pills(page)).toHaveCount(0);

      await composer.fill("");
      await dictate();
      await expect(pills(page)).toHaveCount(1);
      await composer.press("Enter");
      await expect(page.getByText("there is nothing to send yet")).toBeVisible();
      await expectComposerText(composer, MARK);
      await composer.press("Home");
      await composer.pressSequentially("One ");
      const asked: string[] = [];
      page.once("dialog", (dialog) => {
        asked.push(dialog.message());
        void dialog.dismiss();
      });
      await composer.press("Enter");
      await expect.poll(() => asked.length).toBe(1);
      expect(asked[0]).toContain("failed");
      await expectComposerText(composer, MARK);

      page.once("dialog", (dialog) => void dialog.accept());
      await composer.press("Enter");
      await expectComposerText(composer, "");
      await expect(page.getByTestId("user-message").last()).toContainText("One");
      await expect(page.getByTestId("user-message").last()).not.toContainText("voice");
    } finally {
      await agent.cleanup();
    }
  });
});
