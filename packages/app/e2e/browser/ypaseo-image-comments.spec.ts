// YPaseo fork: see YPASEO.md (comments on images).
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test as base, type Page } from "../support/fixtures";
import {
  createSettledMockAgent,
  createSmallAssistantPng,
  emitSettledAssistantImage,
  encodeDeterministicPng,
  expectAssistantImageRendered,
  openAssistantImageTimeline,
} from "../support/helpers/assistant-images";
import {
  attachImageFromMenu,
  composerLocator,
  expectComposerFocused,
  expectComposerText,
  expectComposerVisible,
  openImageLightbox,
  submitMessage,
  submitMessageWithButton,
} from "../support/helpers/composer";
import {
  editQueuedMessage,
  queuedRow,
  queueMessage,
  seedAgentWithOpenTurn,
} from "../support/helpers/composer-queue";
import {
  installDictationTranscriptHarness,
  installSyntheticMicrophone,
} from "../support/helpers/dictation";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";

const SHOTS = process.env.PASEO_QA_SCREENSHOT_DIR;
/** Makes the mock agent answer in a moment. */
const BRIEFLY = "Emit 1 coalesced agent stream updates.";
const PHONE = { width: 390, height: 844 };

const test = base.extend<{ workspace: SeededWorkspace }>({
  workspace: async ({ page }, provide) => {
    await page.addInitScript(() => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "auto" }));
    });
    const workspace = await seedWorkspace({ repoPrefix: "image-comments-" });
    try {
      await provide(workspace);
    } finally {
      await workspace.cleanup();
    }
  },
});
test.describe.configure({ timeout: 90_000 });
test.use({ actionTimeout: 10_000 });

const field = (page: Page) => page.getByTestId("image-comment-field");
const canvas = (page: Page) => page.getByTestId("attachment-lightbox-canvas");
const picture = (page: Page) => page.getByTestId("attachment-lightbox-image");
const mark = (page: Page, number: number) => page.getByTestId(`image-mark-${number}`);
const caption = (page: Page) => page.getByTestId("image-comment-caption");
const isClosed = (page: Page) => expect(page.getByTestId("attachment-lightbox-close")).toBeHidden();

async function shoot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
}

/** In both themes. The window keeps its width: crossing to a phone's closes the open image. */
async function shootAll(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(300);
    await shoot(page, `${name}-${colorScheme}`);
  }
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Not on the screen");
  return box;
}

/** A click on the image, in parts of its size. */
async function pressPicture(page: Page, x: number, y: number): Promise<void> {
  const box = await boxOf(picture(page));
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

/** Where a mark lies on the image, in parts of its size. */
async function placeOf(page: Page, number: number) {
  const [image, ring] = [await boxOf(picture(page)), await boxOf(mark(page, number))];
  return {
    x: (ring.x + ring.width / 2 - image.x) / image.width,
    y: (ring.y + ring.height / 2 - image.y) / image.height,
  };
}

async function expectPlace(page: Page, number: number, x: number, y: number): Promise<void> {
  await expect
    .poll(async () => {
      const place = await placeOf(page, number);
      return Math.abs(place.x - x) < 0.01 && Math.abs(place.y - y) < 0.01;
    })
    .toBe(true);
}

async function openChatImage(page: Page, workspace: SeededWorkspace) {
  const image = await createSmallAssistantPng(workspace, {
    alt: "The plan",
    fileName: "plan.png",
    width: 900,
    height: 600,
  });
  const agent = await createSettledMockAgent(workspace, "Comments on an image");
  await emitSettledAssistantImage(workspace.client, agent, image);
  await openAssistantImageTimeline(page, agent);
  await expectAssistantImageRendered(page, image);
  await page.getByRole("button", { name: image.alt }).first().click();
  await expect(picture(page)).toBeVisible();
  return { agent, image };
}

const attach = (page: Page) =>
  attachImageFromMenu(page, {
    name: "mine.png",
    mimeType: "image/png",
    buffer: encodeDeterministicPng(600, 900),
  });

interface SentImage {
  type: string;
  text?: string;
  images?: { comments?: unknown }[];
}
interface TimelineReader {
  fetchAgentTimeline(
    agentId: string,
    request: { direction: "tail"; limit: number },
  ): Promise<{ entries: { item: SentImage }[] }>;
}

test("marks on an image of the chat go with it in the next message", async ({
  page,
  workspace,
}) => {
  const { agent, image } = await openChatImage(page, workspace);
  await expect(caption(page)).toContainText("Tap a spot");
  await shoot(page, "chat-open");

  await pressPicture(page, 0.25, 0.5);
  await expect(field(page)).toBeFocused();
  await expectPlace(page, 1, 0.25, 0.5);
  // This host has no dictation.
  await expect(page.getByTestId("image-comment-dictate")).toHaveCount(0);
  await page.keyboard.type("This line is too thin.");
  await pressPicture(page, 0.8, 0.2);
  await expect(mark(page, 2)).toBeVisible();
  await expect(field(page)).toHaveValue("");
  await page.keyboard.type("Put the title here.");
  await page.getByTestId("image-comment-choice-whole").click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("I like it otherwise.");
  await expectPlace(page, 1, 0.25, 0.5);
  await shootAll(page, "chat-writing");

  // The mark under the pointer opens instead of a third one.
  await pressPicture(page, 0.25, 0.5);
  await expect(field(page)).toHaveValue("This line is too thin.");
  await expect(mark(page, 3)).toHaveCount(0);

  await page.keyboard.press("Enter");
  await isClosed(page);
  await expectComposerFocused(page);
  const pill = page.getByTestId("image-with-comments").first();
  await expect(pill).toContainText("3 comments");
  await shootAll(page, "chat-in-message");

  await submitMessage(page, `See my comments. ${BRIEFLY}`);
  const sent = page.getByTestId("user-message").filter({ hasText: "See my comments." });
  await expect(sent.getByTestId("image-with-comments")).toContainText("I like it otherwise.");
  await shootAll(page, "chat-sent");
  await sent.getByRole("button", { name: "Open image attachment" }).click();
  await expect(caption(page)).toContainText("This line is too thin.");
  await expectPlace(page, 2, 0.8, 0.2);
  await shootAll(page, "chat-sent-open");
  await page.keyboard.press("Escape");
  await isClosed(page);

  // The chat's own picture starts again without comments.
  await page.getByRole("button", { name: image.alt }).first().click();
  await expect(caption(page)).toContainText("Tap a spot");
  await expect(mark(page, 1)).toHaveCount(0);

  const reader = workspace.client as unknown as TimelineReader;
  const timeline = await reader.fetchAgentTimeline(agent.id, { direction: "tail", limit: 0 });
  expect(JSON.stringify(timeline.entries)).toContain("This line is too thin.");
});

test("Escape leaves the comment first, and clearing it takes the image out again", async ({
  page,
  workspace,
}) => {
  const { image } = await openChatImage(page, workspace);
  const pill = page.getByTestId("image-with-comments");

  // A mark that says nothing goes away with its panel.
  await pressPicture(page, 0.5, 0.5);
  await expect(mark(page, 1)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field(page)).toBeHidden();
  await expect(mark(page, 1)).toHaveCount(0);
  await expect(picture(page)).toBeVisible();

  await page.getByTestId("image-comment-whole").click();
  await page.keyboard.type("Wrong picture?");
  await page.keyboard.press("Escape");
  await expect(caption(page)).toContainText("1 comment goes with your next message");
  await page.keyboard.press("Escape");
  await isClosed(page);
  await expect(pill).toContainText("Wrong picture?");

  await page.getByRole("button", { name: image.alt }).first().click();
  await page.getByTestId("image-comment-whole").click();
  await expect(field(page)).toHaveValue("Wrong picture?");
  await page.getByTestId("image-comment-remove").click();
  await page.keyboard.press("Escape");
  await isClosed(page);
  await expect(pill).toHaveCount(0);
  await expect(page.getByTestId("composer-image-attachment-pill")).toHaveCount(0);
});

test("comments on an uploaded image survive the queue and a zoom", async ({ page }) => {
  const agent = await seedAgentWithOpenTurn({
    repoPrefix: "image-comments-queue-",
    title: "Comments in the queue",
  });
  try {
    await openAgentRoute(page, agent);
    await expectComposerVisible(page);
    await attach(page);
    await openImageLightbox(page);
    await expect(picture(page)).toBeVisible();
    await shootAll(page, "upload-open");

    await canvas(page).hover();
    const fitted = (await boxOf(picture(page))).width;
    for (let turn = 0; turn < 4; turn += 1) await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await boxOf(picture(page))).width).toBeGreaterThan(fitted * 2);
    const before = await boxOf(canvas(page));
    const shown = await boxOf(picture(page));
    await page.mouse.click(before.x + before.width / 2 + 60, before.y + before.height / 2 - 40);
    await expect(field(page)).toBeFocused();
    const place = {
      x: (before.x + before.width / 2 + 60 - shown.x) / shown.width,
      y: (before.y + before.height / 2 - 40 - shown.y) / shown.height,
    };
    await expectPlace(page, 1, place.x, place.y);
    await expect(mark(page, 1)).toBeInViewport();
    expect((await boxOf(mark(page, 1))).width).toBeCloseTo(28, 0);
    await page.keyboard.type("What is this?");
    await shoot(page, "upload-zoomed");
    await page.keyboard.press("Enter");

    await queueMessage(page, "About the picture.");
    await expect(page.getByTestId("image-with-comments")).toHaveCount(0);
    await editQueuedMessage(page, "About the picture.");
    await expect(queuedRow(page, "About the picture.")).toHaveCount(0);
    await expect(page.getByTestId("image-with-comments")).toContainText("What is this?");
    await openImageLightbox(page);
    await expectPlace(page, 1, place.x, place.y);
    await pressPicture(page, place.x, place.y);
    await expect(field(page)).toHaveValue("What is this?");
    await page.keyboard.press("End");
    await page.keyboard.type(" And why?");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("image-with-comments")).toContainText("And why?");
  } finally {
    await agent.cleanup();
  }
});

test("the same on a phone's screen", async ({ page, workspace }) => {
  await page.setViewportSize(PHONE);
  await openChatImage(page, workspace);
  await shootAll(page, "phone-open");
  await pressPicture(page, 0.3, 0.6);
  await expect(field(page)).toBeFocused();
  await expectPlace(page, 1, 0.3, 0.6);
  await page.keyboard.type("This line is too thin, and it should be a little further to the left.");
  await expect(page.getByTestId("image-comment-panel")).toBeInViewport({ ratio: 1 });
  await shootAll(page, "phone-writing");
  await page.getByTestId("image-comment-done").click();
  await isClosed(page);
  await expect(page.getByTestId("image-with-comments")).toContainText("This line is too thin");
  await shootAll(page, "phone-in-message");
  await submitMessageWithButton(page, `See my comment. ${BRIEFLY}`);
  const sent = page.getByTestId("user-message").filter({ hasText: "See my comment." });
  await sent.getByRole("button", { name: "Open image attachment" }).click();
  await expect(caption(page)).toContainText("This line is too thin");
  await shootAll(page, "phone-sent-open");
});

test("a comment can be dictated", async ({ page, workspace }) => {
  await installSyntheticMicrophone(page);
  const harness = await installDictationTranscriptHarness(page, ["the red one is too big"]);
  await openChatImage(page, workspace);
  await pressPicture(page, 0.5, 0.5);
  await page.keyboard.type("Look:");
  await page.getByTestId("image-comment-dictate").click();
  await harness.waitForAudio();
  await page.waitForTimeout(1200);
  await shoot(page, "dictating");
  await page.getByTestId("image-comment-stop").click();
  await expect(field(page)).toHaveValue("Look: the red one is too big");
  await expect(field(page)).toBeFocused();
  await expectComposerText(composerLocator(page), "");
  await page.keyboard.press("Escape");
  await expect(caption(page)).toContainText("1 comment goes");
});

/** The label of the key hint that belongs to a button. */
async function hintOf(page: Page, button: Locator): Promise<string> {
  const { x, y } = await boxOf(button);
  const label = await page.evaluate(
    (at) => {
      const isAt = ({ dataset }: HTMLElement) =>
        Math.abs(Number(dataset.targetX) - at.x) < 2 &&
        Math.abs(Number(dataset.targetY) - at.y) < 2;
      return [...document.querySelectorAll<HTMLElement>(".ev-hint")].find(isAt)?.dataset.testid;
    },
    { x, y },
  );
  if (!label) throw new Error("No hint at the button");
  return label.replace("ypaseo-evil-hint-", "");
}

test("with modal keys, a comment needs no mouse", async ({ page, workspace }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    localStorage.setItem(
      "ypaseo-evil-settings",
      JSON.stringify({ state: { enabled: true }, version: 0 }),
    );
  });
  await installSyntheticMicrophone(page);
  const harness = await installDictationTranscriptHarness(page, ["spoken words"]);
  await openChatImage(page, workspace);
  await page.keyboard.press("f");
  await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
  await shoot(page, "evil-hints");
  await page.keyboard.type(await hintOf(page, page.getByTestId("image-comment-whole")));
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("jk typed,");
  await page.keyboard.press("Alt+Quote");
  await harness.waitForAudio();
  await page.waitForTimeout(1200);
  await page.keyboard.press("Alt+Quote");
  await expect(field(page)).toHaveValue("jk typed, spoken words");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await isClosed(page);
  // The image was opened in Normal mode, so that is the mode it leaves.
  await expect(composerLocator(page)).not.toBeFocused();
  await expectComposerText(composerLocator(page), "");
  await page.keyboard.press("i");
  await expectComposerFocused(page);
  await expect(page.getByTestId("image-with-comments")).toContainText("jk typed, spoken words");
});
