// YPaseo fork: see YPASEO.md (voice messages). With a stand-in for Codex whose reply names what
// reached it.
import path from "node:path";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { expect, test, type Page } from "../support/fixtures";
import {
  composerLocator,
  expectComposerText,
  expectComposerVisible,
  openAttachmentMenu,
} from "../support/helpers/composer";
import { connectDaemonClient } from "../support/helpers/daemon-client-loader";
import {
  installDictationTranscriptHarness,
  installSyntheticMicrophone,
} from "../support/helpers/dictation";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";

const off = { enabled: false };
test.use({
  e2eDaemonConfig: {
    version: 1,
    agents: {
      providers: {
        codex: {
          enabled: true,
          command: [process.execPath, path.resolve("e2e/fixtures/audio-codex.mjs")],
        },
        claude: off,
        copilot: off,
        opencode: off,
        pi: off,
        omp: off,
      },
    },
  },
});
test.describe.configure({ timeout: 180_000 });

const WORDS = "Take the red one, please.";
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: "disabled" });

async function open(page: Page, answers: (string | Promise<string> | { error: string })[]) {
  await page.setViewportSize({ width: 1280, height: 850 });
  await installSyntheticMicrophone(page);
  const harness = await installDictationTranscriptHarness(page, answers);
  const workspace = await seedWorkspace({ repoPrefix: "voice-message-" });
  const agent = await workspace.client.createAgent({
    provider: "codex",
    cwd: workspace.repoPath,
    workspaceId: workspace.workspaceId,
    title: "Voice messages",
    model: "gpt-audio-test",
    modeId: "full-access",
  });
  await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: agent.id });
  await expectComposerVisible(page);
  // The model's list, which says that it hears, arrives after the chat; an open menu stays as it was.
  const menu = page.getByTestId("message-input-attachment-menu");
  await expect(async () => {
    await openAttachmentMenu(page);
    const hears = await page.getByRole("menuitem", { name: "Add audio" }).isVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    expect(hears).toBe(true);
  }).toPass({ timeout: 30_000 });
  const dictate = async (accept = "Insert transcription") => {
    await page.getByRole("button", { name: "Start dictation" }).click();
    await harness.waitForAudio();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: accept, exact: true }).click();
  };
  return { workspace, agentId: agent.id, dictate };
}

const pill = (page: Page) => page.getByTestId("composer-audio-attachment-pill");
const sent = (page: Page) => page.getByTestId("user-message").last();
const reply = (page: Page) => page.getByTestId("assistant-message").last();

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("voice-transcript")).toHaveCount(0);
}

test("a dictation reaches a model that hears as a recording, with its text for the reader", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { workspace, agentId, dictate } = await open(page, [WORDS, WORDS, WORDS]);
  const composer = composerLocator(page);
  const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
  try {
    await composer.fill("Look here:");
    await dictate();
    await expect(pill(page)).toContainText(/Voice 0:0[12]/);
    await expect(pill(page)).toContainText(WORDS);
    await expectComposerText(composer, "Look here:");
    await shoot(page, "pill");

    await pill(page).click();
    await expect(page.getByTestId("voice-transcript")).toHaveText(WORDS);
    await shoot(page, "sheet");
    await page.getByTestId("voice-play").click();
    await expect(page.getByTestId("voice-play")).toHaveText("Stop");
    await expect(page.getByTestId("voice-play")).toHaveText("Play", { timeout: 10_000 });
    await page.getByTestId("voice-copy-text").click();
    await expect.poll(readClipboard).toBe(WORDS);
    await page.getByTestId("voice-send-as-text").click();
    await expect(pill(page)).toHaveCount(0);
    await expectComposerText(composer, `Look here:\n\`\`\`speech-to-text\n${WORDS}\n\`\`\`\n`);

    await composer.fill("Look here:");
    await dictate();
    await expect(pill(page)).toBeVisible();
    await composer.press("Enter");
    await expect(reply(page)).toHaveText("Heard audio: .wav", { timeout: 30_000 });
    await expect(sent(page)).toContainText("Look here:");
    await expect(sent(page).getByTestId("voice-pill")).toContainText(WORDS);
    await expect(sent(page)).not.toContainText("speech-to-text");
    await expect(pill(page)).toHaveCount(0);

    // Said and sent at once, without any text: the message can still be copied.
    await dictate("Insert transcription and send");
    await expect(page.getByTestId("user-message")).toHaveCount(2, { timeout: 30_000 });
    await expect(sent(page)).not.toContainText("Look here:");
    await expect(page.getByText("Heard audio: .wav", { exact: true })).toHaveCount(2);
    await sent(page).getByTestId("voice-pill").hover();
    await sent(page).getByRole("button", { name: "Copy message" }).click();
    await expect.poll(readClipboard).toBe(WORDS);

    // The words are the host's too: they survive a reload. The audio goes into another message.
    await page.reload();
    await sent(page).getByTestId("voice-pill").click({ timeout: 30_000 });
    await expect(page.getByTestId("voice-transcript")).toHaveText(WORDS);
    await expect(page.getByTestId("voice-send-as-text")).toHaveCount(0);
    await page.getByTestId("voice-copy-audio").click();
    await expect(page.getByText(/^Audio copied/)).toBeVisible();
    await closeSheet(page);
    await openAttachmentMenu(page);
    await page.getByRole("menuitem", { name: "Paste audio" }).click();
    await expect(pill(page)).toContainText(WORDS);

    // Meanwhile the chat got a model that cannot hear. It reads the words.
    const client = await connectDaemonClient<
      Pick<DaemonClient, "setAgentModel" | "close" | "connect">
    >({ clientIdPrefix: "voice-message-model" });
    await client.setAgentModel(agentId, "gpt-text-test");
    await client.close();
    await pill(page).click();
    await expect(page.getByText(/cannot hear recordings. It gets this text/)).toBeVisible();
    await closeSheet(page);
    await composer.click();
    await composer.press("Enter");
    await expect(reply(page)).toHaveText(`Read: ${WORDS}`, { timeout: 30_000 });
    await expect(sent(page).getByTestId("voice-pill")).toContainText(WORDS);

    await page.setViewportSize({ width: 390, height: 844 });
    await sent(page).getByTestId("voice-pill").click();
    await expect(page.getByTestId("voice-transcript")).toHaveText(WORDS);
    await page.waitForTimeout(500);
    await shoot(page, "sheet-phone");
    await closeSheet(page);
    await shoot(page, "sent-phone");
  } finally {
    await workspace.cleanup();
  }
});

test("a recording nobody could transcribe goes out all the same", async ({ page }) => {
  const { workspace, dictate } = await open(page, [{ error: "The speech service is off" }, ""]);
  try {
    await dictate();
    await expect(pill(page)).toContainText(/Voice 0:0[12]/);
    await expect(page.getByTestId("failed-dictation")).toHaveCount(0);
    await pill(page).click();
    await expect(page.getByTestId("voice-transcript")).toHaveText(/No text was understood/);
    await closeSheet(page);
    await composerLocator(page).click();
    await composerLocator(page).press("Enter");
    await expect(reply(page)).toHaveText("Heard audio: .wav", { timeout: 30_000 });

    // The speech service answered, but found no words in it.
    await dictate("Insert transcription and send");
    await expect(page.getByTestId("user-message")).toHaveCount(2, { timeout: 30_000 });
    await expect(sent(page).getByTestId("voice-pill")).toContainText(/Voice 0:0[12]/);
    await expect(page.getByText("Heard audio: .wav", { exact: true })).toHaveCount(2);
  } finally {
    await workspace.cleanup();
  }
});

test("a recording goes out before it is transcribed, and its text follows on every device", async ({
  page,
  context,
}) => {
  let transcribed!: (words: string) => void;
  const words = new Promise<string>((resolve) => (transcribed = resolve));
  let transcribedNext!: (words: string) => void;
  const nextWords = new Promise<string>((resolve) => (transcribedNext = resolve));
  const { workspace, dictate } = await open(page, [words, nextWords]);
  const elsewhere = await context.newPage();
  try {
    await elsewhere.goto(page.url());
    await dictate("Insert transcription and send");
    await expect(reply(page)).toHaveText("Heard audio: .wav", { timeout: 30_000 });
    for (const device of [page, elsewhere])
      await expect(sent(device).getByTestId("voice-pill")).toContainText("Transcribing…");
    await sent(page).getByTestId("voice-pill").click();
    await expect(page.getByTestId("voice-transcript")).toHaveText(/The text appears here/);
    await shoot(page, "waiting");

    // The recorder is free again meanwhile. Its next recording waits in the text box.
    await closeSheet(page);
    await dictate();
    await expect(pill(page)).toContainText("Transcribing…");
    await shoot(page, "waiting-pill");

    transcribed(WORDS);
    await expect(sent(page).getByTestId("voice-pill")).toContainText(WORDS);
    await expect(sent(elsewhere).getByTestId("voice-pill")).toContainText(WORDS, {
      timeout: 30_000,
    });
    await expect(pill(page)).toContainText("Transcribing…");
    await elsewhere.close();
    transcribedNext("And the blue one.");
    await expect(pill(page)).toContainText("And the blue one.");

    await page.reload();
    await expect(sent(page).getByTestId("voice-pill")).toContainText(WORDS, { timeout: 30_000 });
    await expect(pill(page)).toContainText("And the blue one.");
    await composerLocator(page).click();
    await composerLocator(page).press("Enter");
    await expect(page.getByText("Heard audio: .wav", { exact: true })).toHaveCount(2, {
      timeout: 30_000,
    });
    await expect(sent(page).getByTestId("voice-pill")).toContainText("And the blue one.");
  } finally {
    await elsewhere.close();
    await workspace.cleanup();
  }
});
