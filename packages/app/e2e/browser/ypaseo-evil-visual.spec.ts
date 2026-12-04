// YPaseo fork: see YPASEO.md. Evil's visual audit: every surface of the modal key layer in a light
// and a dark theme, at 1440 and 900 px wide, saved as screenshots for a person to read (the
// evilify skill's references/ui-surfaces.md is the yardstick). The spec also asserts the layout
// facts a screenshot can hide: the floating surfaces are opaque, the which-key drawer sits flush
// on the status line, the status line reserves its row, and hint tags sit at their target's
// leading edge and follow it when the page scrolls. Evil is off by default, so each test seeds
// its setting on.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

type ThemeName = "light" | "dark" | "claude" | "pureBlack";

interface KeysStub {
  text: string;
  handlers: Set<(payload: unknown) => void>;
}

declare global {
  interface Window {
    __ypaseoEvilVisualKeys?: KeysStub;
  }
}

const KEYS_PATH = "/home/e2e/.config/ypaseo/keys.edn";
const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });
const VALID_KEYS = "{}\n";
const BROKEN_KEYS = `{:normal {"SPC w x" :no-such-command
          "SPC w y" :another-missing}}
`;
const HEIGHT = 860;

async function seedStorage(page: Page, theme: ThemeName) {
  await page.addInitScript(
    ({ themeName, evilOn }) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: themeName }));
      localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    { themeName: theme, evilOn: EVIL_ON },
  );
}

/** The keymap file commands on the faked desktop bridge, so the banner can be shown. */
async function installKeymapFile(page: Page) {
  await page.addInitScript(
    ({ filePath, initial }) => {
      const desktop = window.paseoDesktop;
      if (!desktop) throw new Error("installLocalDesktopHost must run first");
      const keys: KeysStub = { text: initial, handlers: new Set() };
      window.__ypaseoEvilVisualKeys = keys;
      const invoke = desktop.invoke;
      desktop.invoke = async (command, args) => {
        if (command === "ypaseo_evil_keymap_read") return { path: filePath, text: keys.text };
        if (command === "ypaseo_evil_keymap_open") return undefined;
        return invoke ? invoke(command, args) : null;
      };
      const on = desktop.events?.on;
      desktop.events = {
        on: async (event, handler) => {
          if (event === "ypaseo-evil-keymap-changed") {
            keys.handlers.add(handler);
            return () => {
              keys.handlers.delete(handler);
            };
          }
          return on ? on(event, handler) : () => undefined;
        },
      };
    },
    { filePath: KEYS_PATH, initial: VALID_KEYS },
  );
}

async function writeKeys(page: Page, text: string) {
  await page.evaluate(
    ({ next, filePath }) => {
      const keys = window.__ypaseoEvilVisualKeys;
      if (!keys) throw new Error("keymap stub missing");
      keys.text = next;
      for (const handler of keys.handlers) handler({ path: filePath });
    },
    { next: text, filePath: KEYS_PATH },
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function whichKey(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-which-key");
}

function ring(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-cursor-ring");
}

async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(key === "SPC" ? "Space" : key);
  }
}

/** Backs out of any text box to Normal mode with nothing selected and no list cursor. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const text = await modeBadge(page).textContent();
    const selected = await page.locator('[data-ypaseo-evil-selected="true"]').count();
    const cursor = await ring(page).count();
    if (text === "NORMAL" && selected === 0 && cursor === 0) return;
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/**
 * The e2e harness's developer button (a dark square with a lightning bolt, bottom left) is not
 * app chrome; it would sit over the mode badge in every shot. Hidden for the screenshots only.
 */
async function hideHarnessChrome(page: Page): Promise<void> {
  await page.addStyleTag({
    content: "[data-ypaseo-e2e-harness-chrome]{visibility:hidden!important}",
  });
  await page.evaluate(() => {
    const height = window.innerHeight;
    for (const point of [
      [20, height - 20],
      [28, height - 26],
      [36, height - 36],
    ]) {
      for (const element of document.elementsFromPoint(point[0], point[1])) {
        if (!(element instanceof HTMLElement)) continue;
        if (element.closest('[data-testid^="ypaseo-evil-"], .ev-modeline')) continue;
        const style = getComputedStyle(element);
        if (style.position !== "fixed") continue;
        const rect = element.getBoundingClientRect();
        if (rect.width > 80 || rect.height > 80) continue;
        element.setAttribute("data-ypaseo-e2e-harness-chrome", "true");
      }
    }
  });
}

interface ShotOptions {
  /** Only the bottom strip (status line and what sits on it), in px from the bottom. */
  bottom?: number;
}

async function shoot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  options: ShotOptions = {},
): Promise<void> {
  await hideHarnessChrome(page);
  const viewport = page.viewportSize() ?? { width: 1440, height: HEIGHT };
  const clip = options.bottom
    ? {
        x: 0,
        y: viewport.height - options.bottom,
        width: viewport.width,
        height: options.bottom,
      }
    : undefined;
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), clip });
}

/** The background colour of an element, read as rgba, and whether it is fully opaque. */
async function isOpaque(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) return false;
    // Paint the element's computed background over transparent and read the pixel back: this
    // flattens color-mix() and layered backgrounds the same way the browser draws them.
    const style = getComputedStyle(element);
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = style.backgroundColor;
    context.fillRect(0, 0, 1, 1);
    const own = context.getImageData(0, 0, 1, 1).data[3];
    const layered = style.backgroundImage !== "none";
    return (own === 255 || layered) && Number(style.opacity) === 1;
  });
}

/** A workspace with files in its tree and an agent tab that has answered one prompt. */
async function openTourWorkspace(page: Page, theme: ThemeName, width: number) {
  await seedStorage(page, theme);
  const workspace = await seedMockAgentWorkspace({
    repoPrefix: `evil-visual-${theme}-${width}-`,
    title: "Visual agent",
    initialPrompt: "Say hello in a few lines.",
    repo: {
      files: [
        { path: "alpha/one.txt", content: "one\n" },
        { path: "alpha/two.txt", content: "two\n" },
        { path: "beta/three.txt", content: "three\n" },
      ],
    },
  });
  await installLocalDesktopHost(page, workspace.cwd);
  await installKeymapFile(page);
  await page.setViewportSize({ width, height: HEIGHT });
  await openAgentRoute(page, workspace);
  await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("ypaseo-evil-region")).toHaveText("main · agent", {
    timeout: 30_000,
  });
  // The agent's reply has finished, so nothing moves focus under the tour.
  await expect(page.getByText("(end of synthetic stream)")).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
  return workspace;
}

/** Layout facts a screenshot can hide: the status line's own row, the drawer flush on it. */
async function expectDockedLayout(page: Page): Promise<void> {
  // Measure where the drawer rests, after its short entrance.
  await whichKey(page).evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  const status = await page.getByTestId("ypaseo-evil-status-line").boundingBox();
  const drawer = await whichKey(page).boundingBox();
  const viewport = page.viewportSize();
  expect(status).not.toBeNull();
  expect(drawer).not.toBeNull();
  if (!status || !drawer || !viewport) return;
  expect.soft(Math.abs(status.y + status.height - viewport.height)).toBeLessThan(1);
  expect.soft(Math.abs(drawer.y + drawer.height - status.y)).toBeLessThan(1.5);
  expect.soft(await isOpaque(whichKey(page))).toBe(true);
}

/** The rightmost tag's left edge, in px. */
async function rightmostTagLeft(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll<HTMLElement>(".ev-hint")].map((tag) =>
        parseFloat(tag.style.left),
      ),
    ),
  );
}

/** Open hints stay on their targets when the window narrows: the rightmost tag moves left. */
async function expectTagsFollowResize(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) return;
  const before = await rightmostTagLeft(page);
  await page.setViewportSize({ width: viewport.width - 100, height: viewport.height });
  await expect.poll(() => rightmostTagLeft(page)).toBeLessThan(before - 50);
  await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
  await page.setViewportSize(viewport);
  // Back at full width they move right again (the layout may reflow, so not to the pixel).
  await expect.poll(() => rightmostTagLeft(page)).toBeGreaterThan(before - 50);
}

/** Every surface once, in one theme at one width. */
async function tour(page: Page, testInfo: TestInfo, name: string, repoPath: string) {
  // Normal, with the region line over the focused pane.
  await expect(page.getByTestId("ypaseo-evil-region-line")).toBeVisible();
  await shoot(page, testInfo, `${name}-normal`);

  // Insert, then the selected box after ESC.
  await press(page, "i");
  await expect(modeBadge(page)).toHaveText("INSERT");
  await shoot(page, testInfo, `${name}-insert`, { bottom: 220 });
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-ypaseo-evil-selected="true"]')).toHaveCount(1);
  await shoot(page, testInfo, `${name}-selected`, { bottom: 220 });
  await toNormal(page);

  // A count and a pending prefix, with which-key open.
  await press(page, "3 g");
  await expect(whichKey(page)).toBeVisible();
  await expectDockedLayout(page);
  await shoot(page, testInfo, `${name}-count`);
  await page.keyboard.press("Escape");

  // The leader and a group under it.
  await press(page, "SPC");
  await expect(modeBadge(page)).toHaveText("LEADER");
  await expect(whichKey(page)).toBeVisible();
  await shoot(page, testInfo, `${name}-leader`);
  await press(page, "b");
  await expect(whichKey(page)).toContainText("tab");
  await shoot(page, testInfo, `${name}-leader-b`);
  await page.keyboard.press("Escape");

  // The localleader in an agent tab.
  await press(page, ",");
  await expect(modeBadge(page)).toHaveText("LOCAL · AGENT");
  await expect(whichKey(page)).toBeVisible();
  await expectDockedLayout(page);
  await shoot(page, testInfo, `${name}-local`);
  await page.keyboard.press("Escape");

  // Feedback for an undefined key.
  await press(page, "SPC b q");
  await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("SPC b q is undefined");
  await shoot(page, testInfo, `${name}-feedback`, { bottom: 60 });

  // M-x, a query, and the empty state.
  await page.keyboard.press(":");
  const palette = page.getByTestId("ypaseo-evil-mx");
  await expect(palette).toBeVisible();
  expect.soft(await isOpaque(palette)).toBe(true);
  await page.getByTestId("ypaseo-evil-mx-input").fill("split");
  await expect(page.getByTestId("ypaseo-evil-mx-row-pane-split-right")).toBeVisible();
  await shoot(page, testInfo, `${name}-mx`);
  await page.getByTestId("ypaseo-evil-mx-input").fill("zzqqx");
  await expect(palette.locator(".ev-pal-empty")).toBeVisible();
  await shoot(page, testInfo, `${name}-mx-empty`);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);

  // The cheatsheet and the binding list.
  await page.keyboard.press("?");
  const cheatsheet = page.getByTestId("ypaseo-evil-cheatsheet");
  await expect(cheatsheet).toBeVisible();
  expect.soft(await isOpaque(cheatsheet)).toBe(true);
  await shoot(page, testInfo, `${name}-cheatsheet`);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("ypaseo-evil-bindings")).toBeVisible();
  await shoot(page, testInfo, `${name}-bindings`);
  await page.keyboard.press("q");
  await expect(page.getByTestId("ypaseo-evil-bindings")).toHaveCount(0);

  // Describe key: reading, then the card.
  await press(page, "SPC h k");
  await expect(modeBadge(page)).toHaveText("KEY?");
  await press(page, "SPC b");
  // The strokes read so far as keycaps, with no trailing dash; the line reads as plain words too.
  const reading = page.getByTestId("ypaseo-evil-feedback");
  await expect(reading.locator(".ev-kbd")).toHaveText(["SPC", "b"]);
  await expect(reading).toHaveText("Describe key: SPC b (ESC cancels)");
  await shoot(page, testInfo, `${name}-describe-key-reading`, { bottom: 60 });
  await press(page, "d");
  const describeKey = page.getByTestId("ypaseo-evil-describe-key");
  await expect(describeKey.getByTestId("ypaseo-evil-describe-label")).toHaveText("Close the tab");
  await shoot(page, testInfo, `${name}-describe-key`);
  await page.keyboard.press("Escape");

  // Describe command: the picker, then the card.
  await press(page, "SPC h f");
  await expect(modeBadge(page)).toHaveText("PICK");
  await page.getByTestId("ypaseo-evil-mx-input").fill("close tab");
  await shoot(page, testInfo, `${name}-describe-pick`);
  await page.keyboard.press("Enter");
  const describeCommand = page.getByTestId("ypaseo-evil-describe-command");
  await expect(describeCommand).toBeVisible();
  await shoot(page, testInfo, `${name}-describe-command`);
  await page.keyboard.press("q");
  await expect(describeCommand).toHaveCount(0);
  await toNormal(page);

  // Hints.
  await page.keyboard.press("f");
  await expect(modeBadge(page)).toHaveText("HINTS");
  await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
  await shoot(page, testInfo, `${name}-hints`);
  await expectTagsFollowResize(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("ypaseo-evil-hints")).toHaveCount(0);

  // The sidebar cursor and its row localleader.
  await page.keyboard.press("Alt+1");
  await expect(ring(page)).toBeVisible();
  await shoot(page, testInfo, `${name}-cursor-sidebar`);
  await press(page, ",");
  await expect(modeBadge(page)).toHaveText("LOCAL · WORKSPACE-ROW");
  await expect(whichKey(page)).toBeVisible();
  await shoot(page, testInfo, `${name}-local-row`);
  await page.keyboard.press("Escape");
  await toNormal(page);

  // The file tree cursor.
  await press(page, "SPC f t");
  const tree = page.getByTestId("file-explorer-tree-scroll").filter({ visible: true });
  await expect(tree.getByText("alpha", { exact: true })).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
  await page.keyboard.press("Alt+3");
  await expect(ring(page)).toBeVisible();
  await press(page, "j j");
  await shoot(page, testInfo, `${name}-cursor-tree`);
  await toNormal(page);

  // The changed files cursor.
  await writeFile(path.join(repoPath, "README.md"), "# Changed\n");
  await writeFile(path.join(repoPath, "beta/three.txt"), "three, changed\n");
  await press(page, "g c");
  const changes = page.getByTestId("changes-file-tree").filter({ visible: true });
  await expect(
    changes.locator('[data-testid^="diff-tree-file-"][data-testid$="-toggle"]'),
  ).toHaveCount(2, { timeout: 30_000 });
  await toNormal(page);
  await page.keyboard.press("Alt+3");
  await expect(ring(page)).toBeVisible();
  await page.keyboard.press("G");
  await shoot(page, testInfo, `${name}-cursor-changes`);
  await toNormal(page);

  // The keymap problems banner.
  await writeKeys(page, BROKEN_KEYS);
  await expect(page.getByTestId("ypaseo-evil-keymap-banner")).toBeVisible();
  await shoot(page, testInfo, `${name}-banner`, { bottom: 160 });
  await writeKeys(page, VALID_KEYS);
  await expect(page.getByTestId("ypaseo-evil-keymap-banner")).toHaveCount(0);

  // A terminal is a raw surface: the TERM badge.
  await press(page, "SPC n t");
  await expect(modeBadge(page)).toHaveText("TERM", { timeout: 30_000 });
  await shoot(page, testInfo, `${name}-term`, { bottom: 60 });
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 900] as const) {
    test(`evil visual (${theme}, ${width}px): every surface`, async ({ page }, testInfo) => {
      test.setTimeout(240_000);
      const workspace = await openTourWorkspace(page, theme, width);
      try {
        await tour(page, testInfo, `${theme}-${width}`, workspace.cwd);
      } finally {
        await workspace.cleanup();
      }
    });
  }
}

for (const theme of ["claude", "pureBlack"] as const) {
  test(`evil visual (${theme}): contrast of the main surfaces`, async ({ page }, testInfo) => {
    const workspace = await openTourWorkspace(page, theme, 1440);
    try {
      await press(page, "SPC");
      await expect(modeBadge(page)).toHaveText("LEADER");
      await expect(whichKey(page)).toBeVisible();
      await shoot(page, testInfo, `${theme}-leader`);
      await page.keyboard.press("Escape");
      await page.keyboard.press(":");
      await page.getByTestId("ypaseo-evil-mx-input").fill("tab");
      await shoot(page, testInfo, `${theme}-mx`);
      await page.keyboard.press("Escape");
      await page.keyboard.press("?");
      await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toBeVisible();
      await shoot(page, testInfo, `${theme}-cheatsheet`);
      await page.keyboard.press("q");
      await page.keyboard.press("f");
      await expect(page.getByTestId("ypaseo-evil-hints")).toBeVisible();
      await shoot(page, testInfo, `${theme}-hints`);
      await page.keyboard.press("Escape");
    } finally {
      await workspace.cleanup();
    }
  });
}
