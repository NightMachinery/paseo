// YPaseo fork: see YPASEO.md. Text that can be heard: `say:` links and gloss cards in a chat, by mouse
// and by Evil's keys, from Normal and from the composer. The voice is a fake desktop bridge that
// records what it was asked to say, so nothing is heard while this runs.
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import {
  expectComposerDraftSelection,
  expectComposerText,
  expectComposerVisible,
} from "../support/helpers/composer";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

/** Copies of the screenshots worth keeping, outside the test output directory. */
const EVIDENCE_DIR = process.env.YPASEO_SPEECH_EVIDENCE_DIR;

const FENCE = "```";
const REPLY = `Good morning is [Guten Morgen!](say:de), and **[„Bis bald.“](say:de)** ends a visit.

| English | German |
| --- | --- |
| the station | [der Bahnhof](say:de) |
| the ticket | [die Fahrkarte](say:de) |

${FENCE}gloss-de
Der | Zug | fährt | heute | nicht.
deːɐ̯ | tsuːk | fɛːɐ̯t | ˈhɔʏtə | nɪçt
the | train | goes | today | not
@ Anna
= The train isn't running today.
${FENCE}

${FENCE}gloss-de-hidden
Wo | ist | der | Bahnhof?
voː | ɪst | deːɐ̯ | ˈbaːnhoːf
where | is | the | station
= Where is the station?
${FENCE}

${FENCE}gloss-de-quiz
Ich | möchte | einen | Kaffee.
ɪç | ˈmœçtə | ˈaɪnən | ˈkafe
I | would like | a | coffee
= I would like a coffee.
${FENCE}

That is all.`;

interface Spoken {
  text: string;
  language: string;
  speed: string;
}

/** Makes the fake bridge a Mac with a voice: `ypaseo_speak` lasts until it is stopped or replaced. */
async function installVoice(page: Page): Promise<void> {
  await installLocalDesktopHost(page, "/tmp");
  await page.addInitScript(() => {
    const desktop = window.paseoDesktop!;
    const invoke = desktop.invoke!;
    const spoken: unknown[] = [];
    let finish: ((outcome: string) => void) | null = null;
    Object.assign(window, { spoken });
    desktop.platform = "darwin";
    desktop.invoke = async (command, args) => {
      if (command === "ypaseo_prepare_speech") return null;
      if (command !== "ypaseo_speak" && command !== "ypaseo_stop_speaking") {
        return invoke(command, args);
      }
      finish?.("stopped");
      finish = null;
      if (command === "ypaseo_stop_speaking") return null;
      spoken.push(args);
      return new Promise((resolve) => (finish = resolve));
    };
  });
}

const spokenSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { spoken: Spoken[] }).spoken);

const lastSpoken = async (page: Page) => (await spokenSoFar(page)).at(-1);

const de = (text: string, speed = "slow"): Spoken => ({ text, language: "de", speed });

const playing = (page: Page): Locator => page.locator("[data-ypaseo-playing]");
const cursor = (page: Page): Locator => page.locator("[data-ypaseo-speech-cursor]");
const cards = (page: Page): Locator => page.getByTestId("gloss-card");
const badge = (page: Page): Locator => page.getByTestId("ypaseo-evil-mode");
const composer = (page: Page): Locator =>
  page
    .getByTestId("message-input-root")
    .filter({ visible: true })
    .locator("[data-prompt-editor]")
    .first();

async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) await page.keyboard.press(key === "SPC" ? "Space" : key);
}

/** The letters of the hint on an element, as `press` takes them. Empty when it has none. */
async function lettersOf(page: Page, target: Locator): Promise<string> {
  const { x, y } = (await target.boundingBox())!;
  const tags = await page.locator(".ev-hint").evaluateAll((all) =>
    all.map((tag) => {
      const { targetX, targetY } = (tag as HTMLElement).dataset;
      return { x: Number(targetX), y: Number(targetY), letters: tag.textContent ?? "" };
    }),
  );
  const tag = tags.find((one) => Math.abs(one.x - x) < 1 && Math.abs(one.y - y) < 1);
  return [...(tag?.letters.toLowerCase() ?? "")].join(" ");
}

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

async function openLesson(
  page: Page,
  { evil = false, voice = installVoice, reply = REPLY, cardCount = 3 } = {},
) {
  await voice(page);
  await page.addInitScript(
    ([on]) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "auto" }));
      if (on)
        localStorage.setItem(
          "ypaseo-evil-settings",
          JSON.stringify({ state: { enabled: true }, version: 0 }),
        );
    },
    [evil],
  );
  await page.setViewportSize({ width: 1280, height: 1100 });
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "speech-",
    title: "Travel phrases",
    featureValues: {
      mockStreamingAssistantResponse: reply,
      mockStreamingAssistantIntervalMs: 5,
    },
  });
  try {
    await openAgentRoute(page, agent);
    await expectComposerVisible(page);
    await agent.client.sendAgentMessage(agent.agentId, "Teach me some travel phrases.");
    await agent.client.waitForFinish(agent.agentId, 60_000);
    await expect(page.getByTestId("assistant-message").last()).toContainText("That is all.");
    await expect(cards(page)).toHaveCount(cardCount);
    return agent;
  } catch (error) {
    await agent.cleanup();
    throw error;
  }
}

/** A resize can remount the chat's rows. */
async function show(target: Locator): Promise<void> {
  await expect(() => target.scrollIntoViewIfNeeded({ timeout: 1000 })).toPass({ timeout: 15_000 });
}

async function shootThemes(page: Page, name: string): Promise<void> {
  const sizes = [
    [1280, 1100, "wide"],
    [390, 844, "phone"],
  ] as const;
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const [width, height, label] of sizes) {
      await page.setViewportSize({ width, height });
      await show(cards(page).first());
      await shot(page, `${name}-${theme}-${label}`);
      if (label === "phone") {
        await show(page.getByTestId("say-link-button").first());
        await shot(page, `${name}-${theme}-${label}-top`);
      }
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 1100 });
}

test("say links and gloss cards speak when pressed, and never by themselves", async ({ page }) => {
  test.setTimeout(120_000);
  const domErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /In HTML|nested/.test(message.text())) {
      domErrors.push(message.text());
    }
  });
  const agent = await openLesson(page);
  try {
    expect(await spokenSoFar(page)).toEqual([]);
    expect(domErrors).toEqual([]);
    const buttons = page.getByTestId("say-link-button");
    await expect(buttons).toHaveCount(4);

    await buttons.nth(1).click();
    await expect.poll(() => lastSpoken(page)).toEqual(de("Bis bald."));
    await expect(playing(page)).toHaveCount(1);
    await buttons.nth(1).click();
    await expect(playing(page)).toHaveCount(0);
    await buttons.nth(2).click({ modifiers: ["Shift"] });
    await expect.poll(() => lastSpoken(page)).toEqual(de("der Bahnhof", "natural"));

    const [plain, hidden, quiz] = [0, 1, 2].map((index) => cards(page).nth(index));
    await plain!.getByTestId("gloss-play-slow").click();
    await expect.poll(() => lastSpoken(page)).toEqual(de("Der Zug fährt heute nicht."));
    await expect(playing(page)).toHaveCount(1);
    await plain!.getByTestId("gloss-word").nth(4).click();
    await expect.poll(() => lastSpoken(page)).toEqual(de("nicht"));

    await expect(hidden!).not.toContainText("Bahnhof");
    await expect(quiz!).toContainText("Ich möchte einen Kaffee.");
    await expect(quiz!).not.toContainText("coffee");
    await quiz!.getByTestId("gloss-word").nth(1).click();
    await expect(quiz!).toContainText("would like");
    await expect(quiz!).not.toContainText("coffee");
    await press(page, "Escape");
    await shootThemes(page, "cards");

    await hidden!.getByTestId("gloss-show-text").click();
    await expect(hidden!).toContainText("Wo ist der Bahnhof?");
    await page.waitForTimeout(710);
    await hidden!.getByTestId("gloss-reveal").click();
    await expect(hidden!).toContainText("Where is the station?");
    await quiz!.getByTestId("gloss-translation").click();
    await expect(quiz!).toContainText("I would like a coffee.");
    await shootThemes(page, "opened");
  } finally {
    await agent.cleanup();
  }
});

test("Evil's keys reach every control, and the composer keeps its draft", async ({ page }) => {
  test.setTimeout(120_000);
  const agent = await openLesson(page, { evil: true });
  try {
    await test.step("from the composer: play, repeat, step and stop", async () => {
      await composer(page).click();
      await expect(badge(page)).toHaveText("INSERT");
      await page.keyboard.type("Half a draft");
      await press(page, "ArrowLeft ArrowLeft");
      await press(page, "Control+s");
      await expect.poll(() => lastSpoken(page)).toEqual(de("Ich möchte einen Kaffee."));
      await press(page, "Control+s");
      await expect(playing(page)).toHaveCount(0);
      await press(page, "Control+;");
      expect(await spokenSoFar(page)).toHaveLength(2);
      await press(page, "Control+l n");
      await expect(playing(page)).toHaveCount(0);
      await press(page, "Control+l k");
      await expect(cursor(page)).toHaveCount(1);
      await press(page, "Control+l k");
      await press(page, "Control+l s");
      await expect.poll(() => lastSpoken(page)).toEqual(de("Wo ist der Bahnhof?"));
      await press(page, "Control+s");
      await expect(composer(page)).toBeFocused();
      await expectComposerText(composer(page), "Half a draft");
      const caret = "Half a dra".length;
      await expectComposerDraftSelection(composer(page), caret, caret);
    });

    await test.step("from Normal: lines, words, reveal, repeat", async () => {
      for (let i = 0; i < 4 && (await badge(page).textContent()) !== "NORMAL"; i++) {
        await press(page, "Escape");
      }
      await expect(badge(page)).toHaveText("NORMAL");
      await press(page, "Escape Escape");
      await expect(cursor(page)).toHaveCount(0);
      await press(page, "(");
      const count = (await spokenSoFar(page)).length;
      await expect(cards(page).nth(2)).toHaveAttribute("data-ypaseo-speech-cursor", "");
      expect(await spokenSoFar(page)).toHaveLength(count);
      await press(page, "z a");
      await expect(cards(page).nth(2)).toContainText("I would like a coffee.");
      await page.waitForTimeout(710);
      await press(page, "z a");
      await expect(cards(page).nth(2)).not.toContainText("I would like a coffee.");
      await press(page, "w w");
      await expect(cursor(page)).toContainText("möchte");
      await press(page, "s");
      await expect.poll(() => lastSpoken(page)).toEqual(de("möchte"));
      await press(page, "s");
      await press(page, "S");
      await expect.poll(() => lastSpoken(page)).toEqual(de("möchte", "natural"));
      await press(page, "Escape");
      await expect(playing(page)).toHaveCount(0);
      await press(page, ".");
      await expect.poll(() => lastSpoken(page)).toEqual(de("möchte", "natural"));
      await press(page, "Escape");
      await press(page, "( w");
      await expect(cards(page).nth(1)).not.toContainText("Bahnhof");
      await press(page, "m");
      await expect(pills(page)).toHaveCount(0);
      await press(page, "s w s");
      await expect(cursor(page)).toContainText("ist");
      await press(page, "m");
      await expect(pills(page)).toContainText("ist");
      expect(await pills(page).evaluate((element) => element.outerHTML)).not.toContain("Bahnhof");
      await press(page, "m z a");
      await expect.poll(() => lastSpoken(page)).toEqual(de("der"));
      await press(page, "z R");
      await expect(cards(page).nth(1)).toContainText("Wo ist der Bahnhof?");
      await expect(cards(page).nth(1)).not.toContainText("station");
      await press(page, "( S");
      await expect
        .poll(() => lastSpoken(page))
        .toEqual(de("Der Zug fährt heute nicht.", "natural"));
      await shot(page, "evil-cursor");
      await press(page, "( s");
      await expect.poll(() => lastSpoken(page)).toEqual(de("die Fahrkarte"));
      await press(page, ") s");
      await expect.poll(() => lastSpoken(page)).toEqual(de("Der Zug fährt heute nicht."));
      await press(page, "Escape Escape");
      await expect(cursor(page)).toHaveCount(0);
    });

    await test.step("hints: f reaches the words too, SPC l f only what can be heard", async () => {
      const tags = page.locator(".ev-hint");
      const word = (index: number) => cards(page).nth(2).getByTestId("gloss-word").nth(index);
      await press(page, "f");
      await expect(tags.first()).toBeVisible();
      await shot(page, "evil-hints");
      await press(page, await lettersOf(page, word(0)));
      await expect.poll(() => lastSpoken(page)).toEqual(de("Ich"));
      await expect(word(0)).toContainText("I");
      await expect(tags).toHaveCount(0);
      // With Shift the letters stay for the next word.
      await press(page, "f");
      await expect(tags.first()).toBeVisible();
      const letters = await lettersOf(page, word(2));
      await press(
        page,
        letters.replace(/.$/, (last) => `Shift+${last.toUpperCase()}`),
      );
      await expect.poll(() => lastSpoken(page)).toEqual(de("einen"));
      await press(page, await lettersOf(page, word(3)));
      await expect.poll(() => lastSpoken(page)).toEqual(de("Kaffee"));
      await expect(tags).toHaveCount(0);
      await press(page, "Escape");
      // F holds: it marks a word, and does it once more to take the mark back. Nothing is spoken.
      for (const marked of [[/Kaffee/], []]) {
        await press(page, "Shift+F");
        await expect(tags.first()).toBeVisible();
        await press(page, await lettersOf(page, word(3)));
        await expect(tags).toHaveCount(0);
        await expect(pills(page)).toHaveText(marked);
      }
      await expect.poll(() => lastSpoken(page)).toEqual(de("Kaffee"));
      await press(page, "SPC l");
      await page.waitForTimeout(700);
      await shot(page, "evil-which-key");
      await press(page, "f");
      await expect(tags.first()).toBeVisible();
      await shot(page, "evil-word-hints");
      await press(page, "Escape");
    });
  } finally {
    await agent.cleanup();
  }
});

const pills = (page: Page): Locator => page.getByTestId("word-question-pill");

test("a held word is asked about in the next message", async ({ page }) => {
  test.setTimeout(120_000);
  const agent = await openLesson(page, { evil: true });
  const lastSent = page.getByTestId("user-message").last();
  try {
    const [plain, , quiz] = [0, 1, 2].map((index) => cards(page).nth(index));
    await expect(plain!.getByTestId("gloss-speaker")).toHaveText("Anna:");

    await test.step("the mouse: hold to mark, again to unmark, × on the pill", async () => {
      const word = quiz!.getByTestId("gloss-word").nth(1);
      await word.click({ delay: 900 });
      await expect(quiz!.getByTestId("gloss-word-mark")).toHaveCount(1);
      await expect(pills(page)).toHaveCount(1);
      await expect(quiz!).not.toContainText("would like");
      await word.click({ delay: 900 });
      await expect(pills(page)).toHaveCount(0);
      const link = page.getByTestId("say-link-button").nth(2);
      await link.click({ delay: 900 });
      await expect(pills(page)).toContainText("der Bahnhof");
      await shootThemes(page, "asked");
      expect(await spokenSoFar(page)).toEqual([]);
    });

    await test.step("the keys, and the marks outlive a reload", async () => {
      await composer(page).click();
      await page.keyboard.type("Next, please.");
      for (let i = 0; i < 4 && (await badge(page).textContent()) !== "NORMAL"; i++) {
        await press(page, "Escape");
      }
      await press(page, "( ( ( SPC l g");
      await expect(pills(page)).toHaveCount(2);
      await expect(pills(page).last()).toContainText("Explain the grammar");
      await press(page, "SPC l g");
      await expect(pills(page)).toHaveCount(1);
      await press(page, "w w w m");
      await expect(cursor(page)).toContainText("fährt");
      await expect(pills(page)).toHaveCount(2);
      await press(page, "SPC l g");
      await expect(pills(page).last()).toContainText("Der Zug fährt heute nicht.");
      await expect(pills(page).last()).toContainText("Explain the grammar");
      await shootThemes(page, "asked-keys");
      await page.reload();
      await expect(pills(page)).toHaveCount(3, { timeout: 30_000 });
    });

    await test.step("sent as lines at the end", async () => {
      await composer(page).click();
      await expect(badge(page)).toHaveText("INSERT");
      await press(page, "Enter");
      await expect(lastSent).toContainText(
        "Next, please.\n\n---\nPlease explain „der Bahnhof“\nPlease explain „fährt“ in „Der Zug fährt heute nicht.“\nPlease explain the grammar of „Der Zug fährt heute nicht.“\nOpened: nothing",
        { useInnerText: true },
      );
      await expect(pills(page)).toHaveCount(0);
      await expect(page.getByTestId("gloss-word-mark")).toHaveCount(0);
      await expect(page.getByTestId("gloss-grammar-mark")).toHaveCount(0);
      await shot(page, "asked-sent");
    });
  } finally {
    await agent.cleanup();
  }
});

test("the next message says which cards were opened", async ({ page }) => {
  test.setTimeout(120_000);
  const agent = await openLesson(page);
  const lastSent = page.getByTestId("user-message").last();
  const sendNext = async (text: string) => {
    await composer(page).click();
    await page.keyboard.type(text);
    await press(page, "Enter");
    await expect(lastSent).toContainText(text);
  };
  try {
    await expect(cards(page).nth(1).getByTestId("gloss-reveal")).toHaveText("Next part");
    const quiz = cards(page).nth(2);
    await quiz.getByTestId("gloss-word").nth(1).click();
    await expect(quiz).toContainText("would like");
    await press(page, "Escape");
    await shootThemes(page, "test-cards");

    // It outlives a reload, and the reply is still the same one.
    await page.reload();
    await expect(cards(page)).toHaveCount(3, { timeout: 30_000 });
    await expect(quiz).toContainText("would like");
    await sendNext("I looked one up.");
    await expect(lastSent).toContainText("I looked one up.\n\n---\nOpened: „möchte“", {
      useInnerText: true,
    });

    // The same sentences in a new reply are to be guessed again.
    await agent.client.waitForFinish(agent.agentId, 60_000);
    const [hidden, again] = [cards(page).nth(-2), cards(page).nth(-1)];
    await expect(cards(page)).toHaveCount(6);
    await expect(again).not.toContainText("would like");
    await hidden.getByTestId("gloss-show-text").click();
    await page.waitForTimeout(710);
    await hidden.getByTestId("gloss-reveal").click();
    await again.getByTestId("gloss-translation").click();
    await page.waitForTimeout(710);
    await again.getByTestId("gloss-translation").click();
    await expect(again).not.toContainText("I would like a coffee.");
    await sendNext("I looked at them all.");
    await expect(lastSent).toContainText("I looked at them all.\n\n---\nOpened: all 2", {
      useInnerText: true,
    });
    await shot(page, "opened-sent");
  } finally {
    await agent.cleanup();
  }
});

test("quick presses at completion keep the translation covered on a narrow phone", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const reply = `${FENCE}gloss-de-hidden
Die | Fahrkartenkontrolle | beginnt | heute | erst | kurz | vor | dem | Ziel.
diː | ˈfaːɐ̯kaʁtn̩kɔnˌtʁɔlə | bəˈɡɪnt | ˈhɔʏtə | eːɐ̯st | kʊʁts | foːɐ̯ | deːm | tsiːl
the | ticket inspection | starts | today | only | shortly | before | the | destination
+ Fahr·karten·kontrolle
@ Zugpersonal
= Today tickets are checked just before arrival.
${FENCE}

That is all.`;
  const agent = await openLesson(page, { reply, cardCount: 1 });
  try {
    await page.setViewportSize({ width: 360, height: 740 });
    const card = cards(page).first();
    const words = card.getByTestId("gloss-word");
    const main = card.getByTestId("gloss-reveal");
    const translation = "Today tickets are checked";
    const twice = async (target: Locator) => {
      await show(target);
      const box = (await target.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.click(x, y);
      await page.mouse.click(x, y);
      await expect(main).toHaveText("Show the translation");
      await expect(card).toContainText("Die Fahrkartenkontrolle beginnt");
      await expect(card).not.toContainText(translation);
    };
    await show(card);
    await expect(words).toHaveCount(9);
    await expect(words.last()).toHaveAccessibleName("Covered word 9 of 9");
    await words.last().click({ delay: 900 });
    await expect(pills(page)).toHaveCount(0);
    await expect(words.last()).toHaveAccessibleName("Covered word 9 of 9");
    expect(await spokenSoFar(page)).toEqual([]);
    await shot(page, "covered");
    await main.click();
    await main.click();
    await expect(words.nth(1)).toContainText("Fahr···");
    await shot(page, "partly");
    for (let i = 2; i < 10; i++) await main.click();
    await expect(words.last()).toHaveAccessibleName("Covered word 9 of 9");
    expect((await words.last().boundingBox())!.y).toBeGreaterThan(
      (await words.first().boundingBox())!.y,
    );
    await twice(main);
    await show(card);
    await shot(page, "complete");
    await page.waitForTimeout(710);
    const line = card.getByTestId("gloss-translation");
    const layout = async () => {
      const outer = (await card.boundingBox())!;
      const inner = (await line.boundingBox())!;
      return [outer.width, outer.height, inner.x - outer.x, inner.y - outer.y, inner.height];
    };
    const covered = await layout();
    await line.click();
    await expect(card).toContainText(translation);
    // It breaks into the same lines, so nothing moves.
    expect(await layout()).toEqual(covered);
    await expect(main).toHaveText("Hide again");
    for (const word of await words.all())
      await word.evaluate((element) => (element as HTMLElement).click());
    await expect(card).toContainText("destination");
    await show(card);
    await shot(page, "all-open");
    await page.waitForTimeout(710);
    await main.click();
    await expect(card).not.toContainText("destination");
    await expect(card).not.toContainText("Ziel");
    await page.waitForTimeout(710);
    for (let i = 0; i < 10; i++) await main.click();
    await expect(words.last()).toHaveAccessibleName("Covered word 9 of 9");
    await twice(words.last());
    await expect(pills(page)).toHaveCount(0);
    const grammar = card.getByTestId("gloss-grammar");
    await expect(grammar).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(710);
    await grammar.click();
    await expect(grammar).toHaveAttribute("aria-pressed", "true");
    await expect(pills(page)).toContainText("Die Fahrkartenkontrolle");
    await show(card);
    await shot(page, "grammar");
  } finally {
    await agent.cleanup();
  }
});

/** Corrects one word, fills in others, and answers as docs/ypaseo-speech.md asks of a program. */
const IPA_PROGRAM = `require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { words, ipa } = JSON.parse(line);
  const known = { "heute": "ˈhɔɪ̯tə", "Guten": "ˈɡuːtn̩", "Tag!": "taːk" };
  const answer = JSON.stringify({ ipa: words.map((word, at) => known[word] ?? ipa[at]) });
  setTimeout(() => console.log(answer), 700);
});`;

test("the keys open a cut word from the left, and hints reach each segment", async ({ page }) => {
  test.setTimeout(120_000);
  const reply = `${FENCE}gloss-de-hidden\nHaustür | klemmt.\n- | -\ndoor | is stuck\n+ Haus·tür\n${FENCE}\n\nThat is all.`;
  const agent = await openLesson(page, { evil: true, reply, cardCount: 1 });
  try {
    const parts = cards(page).first().getByTestId("gloss-piece");
    await expect(badge(page)).toHaveText("NORMAL");
    await press(page, "( w s");
    await expect(parts).toHaveText(["Haus", "···"]);
    await expect.poll(() => lastSpoken(page)).toEqual(de("Haustür"));
    await press(page, "m");
    await expect(pills(page)).toHaveCount(0);
    await press(page, "SPC l f");
    await shot(page, "segments-hints");
    await press(page, "Escape");
    await press(page, "s");
    await expect(parts).toHaveCount(0);
    await expect(cursor(page)).toContainText("Haustür");
    await press(page, "m");
    await expect(pills(page)).toContainText("Haustür");
  } finally {
    await agent.cleanup();
  }
});

test("m puts letters on every word that can be asked about", async ({ page }) => {
  test.setTimeout(120_000);
  const agent = await openLesson(page, { evil: true });
  const tags = page.locator(".ev-hint");
  const word = (card: number, index: number) =>
    cards(page).nth(card).getByTestId("gloss-word").nth(index);
  try {
    await expect(badge(page)).toHaveText("NORMAL");
    await press(page, "m");
    await expect(badge(page)).toHaveText("HINTS");
    // Two play links (two more are above the screen), five words, their grammar, four words and
    // their grammar. The words of the listening card are covered, and so is its grammar.
    await expect(tags.first()).toBeVisible();
    await shot(page, "mark-hints");
    await expect(tags).toHaveCount(13);
    const [train, coffee] = [await lettersOf(page, word(0, 1)), await lettersOf(page, word(2, 3))];
    await press(page, train.toUpperCase());
    await expect(pills(page)).toHaveText([/Zug/]);
    await expect(tags).toHaveCount(13);
    await press(page, coffee);
    await expect(pills(page)).toHaveText([/Zug/, /Kaffee/]);
    await expect(tags).toHaveCount(0);
    expect(await spokenSoFar(page)).toEqual([]);
    await expect(cards(page).nth(2)).not.toContainText("coffee");

    // F gives letters to the same words, among everything else in the window, and none to the
    // rest of a card. A listening card's words are covered.
    await press(page, "Shift+F");
    await expect(tags.first()).toBeVisible();
    await shot(page, "hold-hints");
    expect(await tags.count()).toBeGreaterThan(13);
    expect(await lettersOf(page, word(0, 1))).not.toBe("");
    expect(await lettersOf(page, word(1, 0))).toBe("");
    for (const control of ["gloss-play-slow", "gloss-translation"])
      expect(await lettersOf(page, cards(page).nth(0).getByTestId(control))).toBe("");
    const third = await lettersOf(page, word(2, 2));
    await press(
      page,
      third.replace(/.$/, (last) => `Shift+${last.toUpperCase()}`),
    );
    await expect(pills(page)).toHaveText([/Zug/, /Kaffee/, /einen/]);
    await press(page, third);
    await expect(pills(page)).toHaveText([/Zug/, /Kaffee/]);
    await expect(tags).toHaveCount(0);
    expect(await spokenSoFar(page)).toEqual([]);

    // The same letters take a mark back. At the cursor, m acts at once.
    await press(page, "SPC l a");
    await press(page, train);
    await expect(pills(page)).toHaveText([/Kaffee/]);
    await press(page, "( w m");
    await expect(tags).toHaveCount(0);
    await expect(pills(page)).toHaveText([/Kaffee/, /Ich/]);
    // A line alone is no word yet.
    await press(page, "( m");
    await expect(tags.first()).toBeVisible();
    await press(page, "Escape");
  } finally {
    await agent.cleanup();
  }
});

test("each part of a cut word has its meaning, and the word has its own", async ({ page }) => {
  test.setTimeout(120_000);
  const folder = join(process.env.E2E_PASEO_HOME!, "ipa-checks");
  await mkdir(folder, { recursive: true });
  const program = `require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { ipa, pieces } = JSON.parse(line);
    const known = { Haus: "ˈhaʊ̯s", "tür": "ˌtyːɐ̯", ab: "ˈap", "geschlossen.": "ɡəˌʃlɔsn̩" };
    console.log(JSON.stringify({ ipa, pieces: pieces?.map((parts) => parts.map((part) => known[part] ?? "")) }));
  });`;
  await writeFile(
    join(folder, "check.json"),
    JSON.stringify({ languages: ["de"], command: [process.execPath, "-e", program] }),
  );
  const door = `Die | Haus·tür | ist | ab·geschlossen.
the | house·door = front door | is | off·locked = locked
= The front door is locked.`;
  const news = `Die | Donau·dampf·schiff·fahrts·gesellschaft | sieht | die | 20-·Uhr-·Nach·richten.
the | Danube·steam·ship·journey's·company = Danube steamboat company | watches | the | twenty·o'clock·after·direct = eight o'clock news
= The steamboat company watches the evening news.`;
  const reply = [
    `${FENCE}gloss-de-hidden\n${door}\n${FENCE}`,
    `${FENCE}gloss-de-quiz\n${door}\n${FENCE}`,
    `${FENCE}gloss-de-open\n${news}\n${FENCE}`,
    "That is all.",
  ].join("\n\n");
  const agent = await openLesson(page, { evil: true, reply, cardCount: 3 });
  try {
    const [hidden, quiz, open] = [0, 1, 2].map((index) => cards(page).nth(index));
    const parts = (card: Locator) => card.getByTestId("gloss-piece");
    await expect(parts(quiz!)).toHaveText([
      "Hausˈhaʊ̯s···",
      "türˌtyːɐ̯···",
      "abˈap···",
      "geschlossen.ɡə\u2060ˌʃlɔsn̩···",
    ]);
    await shot(page, "parts-arrive");
    const box = hidden!.getByTestId("gloss-word").nth(1);
    const height = async () => Math.round((await box.boundingBox())!.height);
    const before = await height();
    await parts(hidden!).nth(1).click();
    await expect(parts(hidden!).nth(1)).toHaveText("türˌtyːɐ̯···");
    await parts(hidden!).nth(1).click();
    await expect(parts(hidden!).nth(1)).toHaveText("türˌtyːɐ̯door");
    await box.getByTestId("gloss-whole").click();
    await expect(box).toContainText("front door");
    expect(await height()).toBe(before);
    await shot(page, "parts-opened");

    // By key: the spelling from the left, then each meaning, then the word's.
    await page.keyboard.press("Escape");
    await press(page, "( ( w w s");
    await expect(parts(quiz!).nth(0)).toContainText("house");
    await press(page, "s s");
    await expect(quiz!.getByTestId("gloss-whole").first()).toHaveText("front door");
    await expect(quiz!).not.toContainText("off");
    await press(page, "m");
    await expect(pills(page)).toHaveText([/Haustür/]);

    for (const [width, scheme] of [
      [360, "light"],
      [360, "dark"],
      [1280, "dark"],
    ] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 1100 });
      await show(open!);
      await shot(page, `parts-${width}-${scheme}`);
      const edge = (await open!.boundingBox())!;
      for (const part of await parts(open!).all()) {
        const at = (await part.boundingBox())!;
        expect(at.x + at.width).toBeLessThanOrEqual(edge.x + edge.width);
      }
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
    await agent.cleanup();
  }
});

test("a pronunciation stands behind its word, and only the host's program gets it there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const folder = join(process.env.E2E_PASEO_HOME!, "ipa-checks");
  const asked: string[][] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const text = String(payload);
      if (text.includes("speech.check_ipa.request")) asked.push(JSON.parse(text).message.words);
    }),
  );
  const row = "Ich | bin | Anna /ˈana/ | Petersen /ˈpeːtɐzn̩/.";
  const reply = `${FENCE}gloss-de\n${row}\nI | am | Anna | Petersen\n= I am Anna Petersen.\n${FENCE}\n\nThat is all.`;
  const agent = await openLesson(page, { reply, cardCount: 1 });
  try {
    const card = cards(page).first();
    await expect(card).toContainText("Ich bin Anna Petersen.");
    await expect(card).toContainText("[ˈana ˈpeːtɐzn̩]");
    await expect(card).not.toContainText("/");
    const name = card.getByTestId("gloss-word").nth(3);
    await expect(name).toContainText("ˈpeːtɐzn̩");
    await name.click();
    await expect.poll(() => lastSpoken(page)).toEqual(de("Petersen"));
    await shot(page, "ipa-behind-word");

    await mkdir(folder, { recursive: true });
    const command = [process.execPath, "-e", IPA_PROGRAM];
    await writeFile(join(folder, "check.json"), JSON.stringify({ languages: ["de"], command }));
    await page.reload();
    await expect.poll(() => asked.at(-1), { timeout: 30_000 }).toEqual(row.split(" | "));
  } finally {
    await rm(folder, { recursive: true, force: true });
    await agent.cleanup();
  }
});

test("a program on the host corrects and fills in the pronunciation", async ({ page }) => {
  test.setTimeout(120_000);
  const folder = join(process.env.E2E_PASEO_HOME!, "ipa-checks");
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "check.json"),
    JSON.stringify({ languages: ["de"], command: [process.execPath, "-e", IPA_PROGRAM] }),
  );
  const asked: string[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const text = String(payload);
      if (!text.includes("speech.check_ipa.request")) return;
      asked.push(JSON.parse(text).message.words.join(" "));
    }),
  );
  const bare = `${FENCE}gloss-de\nGuten | Tag!\n-\ngood | day\n= Hello!\n${FENCE}`;
  const agent = await openLesson(page, { reply: `${bare}\n\n${REPLY}`, cardCount: 4 });
  try {
    const [filled, corrected] = [cards(page).nth(0), cards(page).nth(1)];
    await expect(filled).toContainText("[ˈɡuːtn̩ taːk]");
    await expect(corrected).toContainText("[deːɐ̯ tsuːk fɛːɐ̯t ˈhɔɪ̯tə nɪçt]");
    await expect(corrected.getByTestId("gloss-word").nth(3)).toContainText("ˈhɔɪ̯tə");
    const words = asked.filter(Boolean);
    expect(new Set(words).size).toBe(words.length);

    // Its line is free from the start, so the card keeps its height when the answer comes.
    await page.reload();
    const space = filled.getByTestId("gloss-ipa-space");
    await expect(space).toBeVisible({ timeout: 30_000 });
    const before = (await filled.boundingBox())!.height;
    await expect(filled).toContainText("[ˈɡuːtn̩ taːk]");
    await expect(space).toHaveCount(0);
    expect((await filled.boundingBox())!.height).toBe(before);
    await shot(page, "ipa-filled");
  } finally {
    await rm(folder, { recursive: true, force: true });
    await agent.cleanup();
  }
});

test("the next message names a word without a pronunciation, and its card fills in later", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const folder = join(process.env.E2E_PASEO_HOME!, "ipa-checks");
  const taught = join(folder, "taught.txt");
  await mkdir(folder, { recursive: true });
  const program = `require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const name = require("fs").existsSync(process.argv[1]) ? "ˈzaːʁa" : "";
    const known = { Ich: "ɪç", "heiße": "ˈhaɪ̯sə", "Sara.": name };
    console.log(JSON.stringify({ ipa: JSON.parse(line).words.map((word) => known[word]) }));
  });`;
  await writeFile(
    join(folder, "check.json"),
    JSON.stringify({ languages: ["de"], command: [process.execPath, "-e", program, taught] }),
  );
  const reply = `${FENCE}gloss-de\nIch | heiße | Sara.\nI | am called | Sara\n= My name is Sara.\n${FENCE}\n\nThat is all.`;
  const agent = await openLesson(page, { reply, cardCount: 1 });
  try {
    const card = cards(page).first();
    await expect(card).toContainText("[ɪç ˈhaɪ̯sə]");
    await composer(page).click();
    // A turn that writes no other card, during which the program learns the name.
    await page.keyboard.type("Hold a running shell tool call for 2000ms");
    await press(page, "Enter");
    await expect(page.getByTestId("user-message").last()).toContainText(
      "2000ms\n\n---\nNo IPA: „Sara“",
      { useInnerText: true },
    );
    await shot(page, "ipa-missing");
    await writeFile(taught, "");
    await expect(card).toContainText("[ɪç ˈhaɪ̯sə ˈzaːʁa]");
    await shot(page, "ipa-taught");
  } finally {
    await rm(folder, { recursive: true, force: true });
    await agent.cleanup();
  }
});

test("a cut word is a box of segments, each with its own pronunciation", async ({ page }) => {
  test.setTimeout(120_000);
  const folder = join(process.env.E2E_PASEO_HOME!, "ipa-checks");
  await mkdir(folder, { recursive: true });
  const program = `require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
    const { words, ipa, pieces } = JSON.parse(line);
    const known = { "Haus": "ˈhaʊ̯s", "tür": "ˌtyːɐ̯", "klinke": "ˌklɪŋkə" };
    console.log(JSON.stringify({ ipa, pieces: pieces?.map((parts) => parts.map((part) => known[part])) }));
  });`;
  await writeFile(
    join(folder, "check.json"),
    JSON.stringify({ languages: ["de"], command: [process.execPath, "-e", program] }),
  );
  const reply = `${FENCE}gloss-de-hidden
Die | Haustürklinke | klemmt.
diː | ˈhaʊ̯styːɐ̯ˌklɪŋkə | klɛmt
the | front door handle | is stuck
+ Haus·tür·klinke
= The handle of the front door is stuck.
${FENCE}

That is all.`;
  const agent = await openLesson(page, { reply, cardCount: 1 });
  try {
    const card = cards(page).first();
    const word = card.getByTestId("gloss-word").nth(1);
    const parts = word.getByTestId("gloss-piece");
    await expect(parts).toHaveText(["··· ", "··· ", "··· "]);
    const widths = async () =>
      (await parts.all()).map(async (part) => Math.round((await part.boundingBox())!.width));
    expect(new Set(await Promise.all(await widths())).size).toBe(1);
    const shoot = async (name: string) => {
      for (const colorScheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme });
        await shot(page, `${name}-${colorScheme}`);
      }
    };
    const height = async () => Math.round((await word.boundingBox())!.height);
    const before = await height();
    await show(card);
    await shoot("segments-covered");

    // Any one of them, and only that one.
    await parts.nth(1).click();
    await expect(parts).toHaveText(["··· ", "türˌtyːɐ̯", "··· "]);
    await expect(parts.nth(1)).toHaveAccessibleName("tür, part 2 of 3");
    await shoot("segments-one");

    await card.getByTestId("gloss-reveal").click();
    await card.getByTestId("gloss-reveal").click();
    await expect(parts).toHaveText(["Hausˈhaʊ̯s", "türˌtyːɐ̯", "··· "]);
    expect(await height()).toBe(before);
    await parts.nth(2).click();
    await expect(parts).toHaveCount(0);
    await expect(word).toHaveText(/^Haustürklinkeˈhaʊ̯styːɐ̯\u2060ˌklɪŋkə···$/);
    await expect(word).toHaveAccessibleName("Haustürklinke");
    expect(await height()).toBe(before);
    await shoot("segments-complete");
    await page.waitForTimeout(710);
    await word.click();
    await expect(word).toContainText("front door handle");
    await shoot("segments-meaning");
    await page.setViewportSize({ width: 360, height: 740 });
    await show(card);
    await shot(page, "segments-narrow");
  } finally {
    await rm(folder, { recursive: true, force: true });
    await agent.cleanup();
  }
});

/** A browser that notes when it would play a sound, without playing it or decoding it. */
async function installSilentOutput(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const played: { at: number; bytes: number }[] = [];
    let source: EventTarget | null = null;
    Object.assign(window, { played, endSound: () => source?.dispatchEvent(new Event("ended")) });
    class SilentContext {
      destination = null;
      resume = async () => {};
      suspend = async () => {};
      decodeAudioData = async (data: ArrayBuffer) => ({ bytes: data.byteLength });
      createBufferSource() {
        const node = Object.assign(new EventTarget(), {
          buffer: null as { bytes: number } | null,
          connect() {},
          start: () => played.push({ at: performance.now(), bytes: node.buffer!.bytes }),
          stop: () => node.dispatchEvent(new Event("ended")),
        });
        source = node;
        return node;
      }
    }
    Object.assign(window, { AudioContext: SilentContext });
  });
}

/** Presses, waits for the sound to begin, ends it, and returns how long the start took. */
async function timeToSound(page: Page, button: Locator): Promise<number> {
  const elapsed = await button.evaluate(async (element) => {
    const { played } = window as unknown as { played: { at: number; bytes: number }[] };
    const count = played.length;
    const start = performance.now();
    (element as HTMLElement).click();
    while (played.length === count) await new Promise((resolve) => setTimeout(resolve, 1));
    if (played.at(-1)!.bytes < 1000) throw new Error("The host sent no sound");
    return played.at(-1)!.at - start;
  });
  await expect(playing(page)).toHaveCount(1);
  await page.evaluate(() => (window as unknown as { endSound(): void }).endSound());
  await expect(playing(page)).toHaveCount(0);
  return Math.round(elapsed);
}

function soundsIn(request: string): string[] {
  const { sounds } = JSON.parse(request).message as { sounds: { text: string; speed: string }[] };
  return sounds.map(({ text, speed }) => `${speed}: ${text}`);
}

/** The sounds kept in this browser. */
const keptSounds = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const opening = indexedDB.open("ypaseo-sounds", 1);
        opening.addEventListener("success", () => {
          const count = opening.result.transaction("list").objectStore("list").count();
          count.addEventListener("success", () => {
            opening.result.close();
            resolve(count.result);
          });
        });
      }),
  );

test("a reply's sounds are there before the first press, and without the host", async ({
  page,
}) => {
  test.skip(process.platform !== "darwin", "only a Mac host can speak");
  test.setTimeout(120_000);
  const asked = new Set<string>();
  const pressed: string[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const text = String(payload);
      if (text.includes("speech.get_sounds.request")) {
        for (const sound of soundsIn(text)) asked.add(sound);
      }
      if (text.includes("speech.synthesize_text.request")) pressed.push(text);
    }),
  );
  const agent = await openLesson(page, { voice: installSilentOutput });
  try {
    for (const sound of [
      "slow: Guten Morgen!",
      "slow: Ich möchte einen Kaffee.",
      "slow: möchte",
      "natural: Ich möchte einen Kaffee.",
    ]) {
      await expect.poll(() => [...asked]).toContain(sound);
    }
    await expect
      .poll(async () => (await keptSounds(page)) - asked.size, { timeout: 90_000 })
      .toBe(0);
    await page.context().setOffline(true);
    const card = cards(page).nth(2);
    const sentence = await timeToSound(page, card.getByTestId("gloss-play-slow"));
    const natural = await timeToSound(page, card.getByTestId("gloss-play-natural"));
    const link = await timeToSound(page, page.getByTestId("say-link-button").nth(2));
    expect(pressed).toEqual([]);
    const description = JSON.stringify({ sentence, natural, link });
    test.info().annotations.push({ type: "press to sound, ms", description });
    process.stdout.write(`press to sound, ms: ${description}\n`);
    expect(Math.max(sentence, natural, link)).toBeLessThan(300);
  } finally {
    await page.context().setOffline(false);
    await agent.cleanup();
  }
});

const EXERCISES = `Now write it yourself:

${FENCE}gloss-de-write
@ Anna (thinks)
Ich | muss | vorsichtig | sein.
ɪç | mʊs | ˈfoːɐ̯zɪçtɪç | zaɪ̯n
I | must | careful | be
= I need to be careful.

Wie | viel | kosten | deine | Stiefel?
viː | fiːl | ˈkɔstn̩ | ˈdaɪ̯nə | ˈʃtiːfl̩
how | much | cost | your | boots
= How much are your boots?
${FENCE}

${FENCE}gloss-de-blank
Ich | gehe | mit | mein[em] | Hund | in | [den] | Park.
ɪç | ˈɡeːə | mɪt | ˈmaɪ̯nəm | hʊnt | ɪn | deːn | paʁk
I | walk | with | my | dog | into | the | park
= I am going to the park with my dog.
${FENCE}

${FENCE}gloss-de-order
Morgen | fahren | wir | mit | dem | Zug.
ˈmɔʁɡn̩ | ˈfaːʁən | viːɐ̯ | mɪt | deːm | tsuːk
tomorrow | travel | we | with | the | train
= Tomorrow we are taking the train.
${FENCE}

That is all.`;
const boxes = (page: Page): Locator => page.getByTestId("exercise-box");
const SENT_ANSWERS = `„I need to be careful.“ → Ich muss sein vorsichtig
„Ich gehe mit mein___ Hund in ___ Park.“ → em, den
„Tomorrow we are taking the train.“ → Morgen fahren wir

---
Opened: while writing: „vorsichtig“`;

test("exercises are written in the chat and go out with the next message", async ({ page }) => {
  test.setTimeout(150_000);
  const agent = await openLesson(page, { reply: EXERCISES, cardCount: 0 });
  const lastSent = page.getByTestId("user-message").last();
  try {
    await expect(boxes(page)).toHaveCount(5);
    // A box without its frame is a gap nobody can see.
    for (const box of await boxes(page).all()) {
      await expect(box).toHaveCSS("border-top-width", "1px");
      await expect(box).toHaveCSS("border-top-style", "solid");
    }
    await expect(page.getByTestId("exercise-card").first()).not.toContainText("vorsichtig");
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await shot(page, `exercises-${theme}-wide`);
      await page.setViewportSize({ width: 390, height: 1300 });
      await show(boxes(page).first());
      await shot(page, `exercises-${theme}-phone`);
      await page.setViewportSize({ width: 1280, height: 1100 });
    }
    await page.emulateMedia({ colorScheme: "light" });

    // Help opens in steps: the words' meanings, one word, the sentence.
    const first = page.getByTestId("exercise").first();
    await first.getByTestId("gloss-reveal").click();
    await expect(first).toContainText("careful");
    await expect(first).not.toContainText("vorsichtig");
    await first.getByTestId("gloss-word").nth(2).click();
    await expect(first.getByTestId("gloss-word").nth(2)).toContainText("vorsichtig");
    await expect.poll(() => lastSpoken(page)).toEqual(de("vorsichtig"));

    // A long answer grows its box instead of scrolling in it.
    const box = boxes(page).first();
    const height = (await box.boundingBox())!.height;
    await box.click();
    await page.keyboard.type("Ich muss sein vorsichtig ".repeat(12));
    expect((await box.boundingBox())!.height).toBeGreaterThan(height * 1.5);
    await shot(page, "exercises-long");
    await box.fill("Ich muss sein vorsichtig");
    expect((await box.boundingBox())!.height).toBe(height);

    await boxes(page).nth(2).click();
    await page.keyboard.type("em");
    await press(page, "Enter");
    await expect(boxes(page).nth(3)).toBeFocused();
    await page.keyboard.type("den");
    await press(page, "Enter");
    await expect(boxes(page).nth(4)).toBeFocused();
    const chips = page.getByTestId("exercise-chip");
    await expect(chips).toHaveCount(6);
    for (const word of ["wir", "Morgen", "wir", "fahren"]) {
      await chips.filter({ hasText: new RegExp(`^${word}$`) }).click();
    }
    await expect(boxes(page).nth(4)).toHaveValue("Morgen fahren");
    await boxes(page).nth(4).click();
    await press(page, "End");
    await page.keyboard.type(" wir");
    await shot(page, "exercises-written");

    // Written answers outlive a reload.
    await page.waitForTimeout(1000);
    await page.reload();
    await expect(boxes(page).first()).toHaveValue("Ich muss sein vorsichtig", { timeout: 30_000 });
    await expect(composer(page)).toHaveAttribute("aria-placeholder", "Send your 3 answers");
    await boxes(page).last().click();
    await press(page, "Enter");
    await expect(composer(page)).toBeFocused();
    await press(page, "Enter");
    await expect(lastSent).toContainText(SENT_ANSWERS, { useInnerText: true });
    await agent.client.waitForFinish(agent.agentId, 60_000);
    await expect(page.getByTestId("exercise-sent").first()).toHaveText("Ich muss sein vorsichtig");
    await expect(boxes(page)).toHaveCount(6);
    await show(page.getByTestId("exercise").first());
    await shot(page, "exercises-sent");
    await page.getByTestId("exercise").first().getByTestId("gloss-translation").click();
    await expect(page.getByTestId("exercise-answer")).toContainText("Ich muss vorsichtig sein.");
    await shot(page, "exercises-compared");
  } finally {
    await agent.cleanup();
  }
});

test("Evil's keys write exercises without the mouse", async ({ page }) => {
  test.setTimeout(150_000);
  const agent = await openLesson(page, { reply: EXERCISES, cardCount: 0, evil: true });
  try {
    await expect(boxes(page)).toHaveCount(5);
    await composer(page).click();
    await press(page, "Escape");
    await expect(badge(page)).toHaveText(/normal/i);
    await press(page, "SPC l i");
    await expect(boxes(page).first()).toBeFocused();
    await expect(badge(page)).toHaveText(/insert/i);
    await page.keyboard.type("Ich muss vorsichtig sein");
    await press(page, "Enter");
    await expect(boxes(page).nth(1)).toBeFocused();
    await press(page, "Shift+Enter");
    await expect(boxes(page).first()).toBeFocused();
    await press(page, "Enter");

    // Help without leaving the box.
    const second = page.getByTestId("exercise").nth(1);
    await press(page, "Control+l v");
    await expect(second).toContainText("boots");
    await expect(boxes(page).nth(1)).toBeFocused();
    await page.keyboard.type("Wie");

    // Escape, on to the next exercise, and into its box.
    await press(page, "Escape");
    await expect(badge(page)).toHaveText(/normal/i);
    await page.keyboard.type(")");
    await expect(page.getByTestId("exercise").nth(2)).toHaveAttribute(
      "data-ypaseo-speech-cursor",
      "",
    );
    await shot(page, "exercises-evil");
    await press(page, "i");
    await expect(boxes(page).nth(2)).toBeFocused();
    await page.keyboard.type("em");
    await press(page, "Enter");
    await page.keyboard.type("den");
    await press(page, "Enter");
    await expect(boxes(page).nth(4)).toBeFocused();
    await page.keyboard.type("Morgen");
    await press(page, "Enter");
    await expect(composer(page)).toBeFocused();
    await page.keyboard.type("Is that right?");
    await press(page, "Enter");
    const sent = page.getByTestId("user-message").last();
    await expect(sent).toContainText("Is that right?\n\n„I need to be careful.“ → Ich muss", {
      useInnerText: true,
    });
    await expect(sent).toContainText("„How much are your boots?“ → Wie");
    await expect(sent).toContainText("→ em, den");
    await expect(sent).toContainText("→ Morgen");
  } finally {
    await agent.cleanup();
  }
});
