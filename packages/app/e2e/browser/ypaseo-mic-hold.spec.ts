// YPaseo fork: see YPASEO.md (microphone hold).
import { expect, test, type Page } from "../support/fixtures";
import { openCommandCenterWithShortcut } from "../support/helpers/command-center";
import { expectComposerText, expectComposerVisible } from "../support/helpers/composer";
import {
  installDictationTranscriptHarness,
  installSyntheticMicrophone,
} from "../support/helpers/dictation";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { openVoiceSettings } from "../support/helpers/voice-settings";

test.describe.configure({ timeout: 180_000 });

interface Counted {
  microphone: { opened: number; tracks: MediaStreamTrack[] };
}

/** Counts how often the page opens the microphone, and which copies of it are still open. */
async function countMicrophones(page: Page) {
  await page.addInitScript(() => {
    const counted = { opened: 0, tracks: [] as MediaStreamTrack[] };
    (window as unknown as Counted).microphone = counted;
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async (constraints: MediaStreamConstraints) => {
        const stream = await open(constraints);
        counted.opened += 1;
        counted.tracks.push(...stream.getTracks());
        return stream;
      },
    });
    const clone = MediaStream.prototype.clone;
    MediaStream.prototype.clone = function () {
      const copy = clone.call(this);
      counted.tracks.push(...copy.getTracks());
      return copy;
    };
  });
  return () =>
    page.evaluate(() => {
      const { opened, tracks } = (window as unknown as Counted).microphone;
      return { opened, live: tracks.filter((track) => track.readyState === "live").length };
    });
}

async function runCommand(page: Page, name: string) {
  await openCommandCenterWithShortcut(page);
  await page.getByTestId("command-center-input").fill(name);
  const panel = page.getByTestId("command-center-panel");
  await panel.getByText(name, { exact: true }).first().click();
  await expect(panel).toHaveCount(0);
}

const shoot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: "disabled" });

test("the microphone stays open between recordings until it is released or its time is up", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  const agent = await seedMockAgentWorkspace({ repoPrefix: "mic-hold-", title: "Microphone hold" });
  await installSyntheticMicrophone(page);
  const microphones = await countMicrophones(page);
  const words = ["One.", "Two.", "Three.", "Four."];
  await installDictationTranscriptHarness(page, [...words]);
  const dot = page.getByTestId("mic-hold-dot");
  const dictate = async (expected: string) => {
    await page.getByRole("button", { name: "Start dictation" }).click();
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "Insert transcription", exact: true }).click();
    await expectComposerText(
      page.getByRole("textbox", { name: "Message agent..." }),
      new RegExp(expected.replace(".", "\\.")),
    );
  };
  try {
    await openAgentRoute(page, agent);
    await expectComposerVisible(page);

    // As before: nothing stays open.
    await dictate(words[0]);
    await expect.poll(microphones).toEqual({ opened: 1, live: 0 });
    await expect(dot).toHaveCount(0);

    await runCommand(page, "Keep the microphone open for 10 minutes");
    await expect(page.getByText("The microphone stays open for 10 minutes")).toBeVisible();
    await expect(dot).toBeVisible();
    await shoot(page, "held");
    await dictate(words[1]);
    await expect.poll(microphones).toEqual({ opened: 2, live: 1 });
    await runCommand(page, "Release the microphone");
    await expect.poll(microphones).toEqual({ opened: 2, live: 0 });
    await expect(dot).toHaveCount(0);

    await runCommand(page, "Keep the microphone open for 10 minutes after each recording");
    await expect.poll(microphones).toEqual({ opened: 2, live: 0 });
    await dictate(words[2]);
    await expect.poll(microphones).toEqual({ opened: 3, live: 1 });
    await dictate(words[3]);
    await expect.poll(microphones).toEqual({ opened: 3, live: 1 });
    await page.evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 11 * 60_000;
    });
    await expect.poll(microphones, { timeout: 10_000 }).toEqual({ opened: 3, live: 0 });
    await expect(dot).toHaveCount(0);
  } finally {
    await agent.cleanup();
  }
});

test("the settings choose how long, and survive a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await openVoiceSettings(page);
  const toggle = page.getByRole("switch", { name: "Keep the microphone open after a recording" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId("mic-hold-minutes")).toBeVisible();
  await toggle.click();
  await page.getByTestId("mic-hold-minutes").getByText("20 min").click();
  await expect(toggle).toBeChecked();
  // The switch slides.
  await page.waitForTimeout(500);
  await shoot(page, "settings");
  await page.reload();
  await expect(toggle).toBeChecked({ timeout: 30_000 });
  await openCommandCenterWithShortcut(page);
  await page.getByTestId("command-center-input").fill("microphone");
  const panel = page.getByTestId("command-center-panel");
  await expect(panel.getByText("Keep the microphone open for 20 minutes")).toBeVisible();
  await expect(panel.getByText("Stop keeping the microphone open after recordings")).toBeVisible();
  await shoot(page, "commands");
});
