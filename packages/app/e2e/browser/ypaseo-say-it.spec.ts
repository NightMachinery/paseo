// YPaseo fork: see YPASEO.md. Exercises the reader answers aloud, with a synthetic microphone and a
// stand-in for Codex whose reply names the audio files that reached it.
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { expectComposerVisible, submitMessage } from "../support/helpers/composer";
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

const EVIDENCE_DIR = process.env.YPASEO_SPEECH_EVIDENCE_DIR;
const FENCE = "```";
const CARDS = `Reply with: Read these aloud.

${FENCE}gloss-de-speak
Ich | muss | mich | beeilen.
ɪç | mʊs | mɪç | bəˈʔaɪlən
I | must | myself | hurry
= I have to hurry.
@ Anna

Wo | ist | der | Bahnhof?
voː | ɪst | deːɐ̯ | ˈbaːnhoːf
where | is | the | station
= Where is the station?
${FENCE}

${FENCE}gloss-de-write
Der | Zug | fährt | heute | nicht.
deːɐ̯ | tsuːk | fɛːɐ̯t | ˈhɔʏtə | nɪçt
the | train | goes | today | not
= The train isn't running today.
${FENCE}

That is all.`;

async function shot(page: Page, name: string): Promise<void> {
  const file = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path: file, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(file, path.join(EVIDENCE_DIR, `${name}.png`));
}

async function openCards(page: Page, { evil = false, silent = false } = {}) {
  await installSyntheticMicrophone(page, { silent });
  await page.addInitScript((on) => {
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "auto" }));
    if (!on) return;
    const settings = { state: { enabled: true }, version: 0 };
    localStorage.setItem("ypaseo-evil-settings", JSON.stringify(settings));
  }, evil);
  await page.setViewportSize({ width: 1280, height: 1000 });
  const workspace = await seedWorkspace({ repoPrefix: "say-it-" });
  try {
    const agent = await workspace.client.createAgent({
      provider: "codex",
      cwd: workspace.repoPath,
      workspaceId: workspace.workspaceId,
      title: "Reading aloud",
      model: "gpt-audio-test",
      modeId: "full-access",
    });
    await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: agent.id });
    await expectComposerVisible(page);
    await workspace.client.sendAgentMessage(agent.id, CARDS);
    await expect(page.getByTestId("assistant-message").last()).toContainText("That is all.");
    await expect(sayButtons(page)).toHaveCount(3);
    return { workspace, agentId: agent.id };
  } catch (error) {
    await workspace.cleanup();
    throw error;
  }
}

const sayButtons = (page: Page): Locator => page.getByTestId("say-it");
const exercise = (page: Page, index: number): Locator => page.getByTestId("exercise").nth(index);
const status = (page: Page): Locator => page.getByTestId("say-it-status");
const composer = (page: Page): Locator =>
  page
    .getByTestId("message-input-root")
    .filter({ visible: true })
    .locator("[data-prompt-editor]")
    .first();

async function record(page: Page, index: number): Promise<void> {
  await exercise(page, index).getByTestId("say-it").click();
  await expect(status(page)).toHaveText("0:01", { timeout: 15_000 });
  await exercise(page, index).getByTestId("say-it").click();
  await expect(exercise(page, index).getByTestId("say-it-play")).toContainText(/You 0:0[12]/);
  await expect(status(page)).toHaveCount(0);
}

test("the reader's voice goes out with the next message", async ({ page }) => {
  test.setTimeout(150_000);
  const { workspace, agentId } = await openCards(page);
  try {
    // The sentence is there; its translation and its sound are not.
    await expect(exercise(page, 0)).toContainText("Ich muss mich beeilen.");
    await expect(exercise(page, 0)).not.toContainText("I have to hurry.");
    await expect(exercise(page, 0)).not.toContainText("bəˈʔaɪlən");
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await shot(page, `say-it-${theme}-wide`);
    }
    await page.emulateMedia({ colorScheme: "light" });

    await exercise(page, 1).getByTestId("exercise-hear").click();
    await expect(exercise(page, 1)).toContainText("where");
    await exercise(page, 1).getByTestId("exercise-hear").click();

    await exercise(page, 0).getByTestId("say-it").click();
    await expect(status(page)).toHaveText("0:02", { timeout: 15_000 });
    await shot(page, "say-it-recording");
    await exercise(page, 0).getByTestId("say-it").click();
    await expect(composer(page)).toHaveAttribute("aria-placeholder", "Send your answer");
    await record(page, 0);
    await record(page, 1);
    // Written and said, then taken back.
    await exercise(page, 2).getByTestId("exercise-box").fill("Der Zug fährt nicht");
    await record(page, 2);
    await shot(page, "say-it-recorded");
    await exercise(page, 2).getByText("Remove").click();
    await expect(exercise(page, 2).getByTestId("say-it-play")).toHaveCount(0);
    await record(page, 2);

    // One can hear oneself, and the recordings outlive a reload.
    await page.waitForTimeout(1000);
    await page.reload();
    const mine = exercise(page, 0).getByTestId("say-it-play");
    await expect(mine).toBeVisible({ timeout: 30_000 });
    await mine.click();
    await expect(mine).toHaveAccessibleName("Stop");
    await expect(mine).toHaveAccessibleName("Play what you said", { timeout: 10_000 });

    await composer(page).click();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Heard audio: .wav, .wav, .wav")).toBeVisible({ timeout: 30_000 });
    const sent = page.getByTestId("user-message").last();
    await expect(sent).toContainText(
      "„Ich muss mich beeilen.“ → (spoken, recording 1)\n„Wo ist der Bahnhof?“ → (spoken, recording 2)\n„The train isn't running today.“ → Der Zug fährt nicht (spoken, recording 3)\n\n---\nOpened: before speaking: all of „Wo ist der Bahnhof?“",
      { useInnerText: true },
    );
    await expect(sent).toContainText("Ich muss mich beeilen.wav");
    await shot(page, "say-it-message");

    // Afterwards both voices are there to compare, and it can be said again.
    const first = exercise(page, 0);
    await first.scrollIntoViewIfNeeded();
    await expect(first.getByTestId("say-it-play")).toBeVisible();
    await expect(first.getByTestId("gloss-play-slow")).toBeVisible();
    await expect(first.getByTestId("say-it")).toHaveText("Say it again");
    await shot(page, "say-it-sent");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(() => first.scrollIntoViewIfNeeded({ timeout: 1000 })).toPass();
    await shot(page, "say-it-sent-phone");

    // A model that cannot listen gets no recording.
    await page.setViewportSize({ width: 1280, height: 1000 });
    const client = await connectDaemonClient<
      Pick<DaemonClient, "setAgentModel" | "close" | "connect">
    >({ clientIdPrefix: "say-it-model" });
    await client.setAgentModel(agentId, "gpt-text-test");
    await client.close();
    await expect(sayButtons(page)).toHaveCount(0);
    await submitMessage(page, CARDS.replace("beeilen", "ausruhen"));
    await expect(page.getByTestId("say-it-unheard").first()).toBeVisible({ timeout: 30_000 });
    await shot(page, "say-it-unheard");
  } finally {
    await workspace.cleanup();
  }
});

test("a dictation sent at once comes before the cards' recordings, which count after it", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const harness = await installDictationTranscriptHarness(page, ["What does it mean?"]);
  const { workspace } = await openCards(page);
  try {
    await record(page, 1);
    await page.getByRole("button", { name: "Start dictation" }).click();
    await harness.waitForAudio();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Insert transcription and send" }).click();
    await expect(page.getByText("Heard audio: .wav, .wav")).toBeVisible({ timeout: 30_000 });
    const sent = page.getByTestId("user-message").last();
    await expect(sent).toContainText("„Wo ist der Bahnhof?“ → (spoken, recording 2)");
    const pills = sent.getByTestId("voice-pill");
    await expect(pills).toHaveCount(2);
    await expect(pills.nth(0)).toContainText("What does it mean?");
    await expect(pills.nth(1)).toContainText("Wo ist der Bahnhof.wav");
  } finally {
    await workspace.cleanup();
  }
});

test("a silent microphone is reported, and nothing is kept", async ({ page }) => {
  test.setTimeout(120_000);
  const { workspace } = await openCards(page, { silent: true });
  try {
    await exercise(page, 0).getByTestId("say-it").click();
    await expect(status(page)).toHaveText("0:01", { timeout: 15_000 });
    await exercise(page, 0).getByTestId("say-it").click();
    await expect(page.getByText(/The microphone heard nothing/)).toBeVisible();
    await expect(sayButtons(page)).toHaveCount(3);
    await expect(page.getByTestId("say-it-play")).toHaveCount(0);
  } finally {
    await workspace.cleanup();
  }
});

test("Evil's keys record, stop and give up", async ({ page }) => {
  test.setTimeout(120_000);
  const { workspace } = await openCards(page, { evil: true });
  const press = async (keys: string) => {
    for (const key of keys.split(" ")) await page.keyboard.press(key === "SPC" ? "Space" : key);
  };
  try {
    await composer(page).click();
    await press("Escape");
    await expect(page.getByTestId("ypaseo-evil-mode")).toHaveText(/normal/i);
    await press("SPC l o");
    await expect(status(page)).toHaveText("0:01", { timeout: 15_000 });
    await press("Escape");
    await expect(status(page)).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(page.getByTestId("say-it-play")).toHaveCount(0);

    // Said cards are passed over.
    for (const index of [0, 1]) {
      await press("SPC l o");
      await expect(exercise(page, index).getByTestId("say-it-status")).toHaveText("0:01", {
        timeout: 15_000,
      });
      await press("SPC l o");
      await expect(exercise(page, index).getByTestId("say-it-play")).toBeVisible();
      await expect(status(page)).toHaveCount(0);
    }
    // From a box, whose caret stays.
    const box = exercise(page, 2).getByTestId("exercise-box");
    await box.click();
    await press("Control+l o");
    await expect(exercise(page, 2).getByTestId("say-it-status")).toHaveText("0:01", {
      timeout: 15_000,
    });
    await press("Control+l o");
    await expect(exercise(page, 2).getByTestId("say-it-play")).toBeVisible();
    await expect(box).toBeFocused();
  } finally {
    await workspace.cleanup();
  }
});
