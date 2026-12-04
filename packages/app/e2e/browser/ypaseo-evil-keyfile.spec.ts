// YPaseo fork: see YPASEO.md. Evil's user keymap file (keys.edn). The browser harness has no
// Electron main, so the desktop bridge is faked the way other specs fake it, plus the two keymap
// commands and the change event: the spec holds the file's text and fires the event itself.
import type { Locator, Page, TestInfo } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { seedWorkspace } from "../support/helpers/seed-client";

type ThemeName = "light" | "dark";

interface KeysStub {
  path: string;
  text: string;
  reads: number;
  opens: number;
  handlers: Set<(payload: unknown) => void>;
}

declare global {
  interface Window {
    __ypaseoEvilKeys?: KeysStub;
  }
}

const KEYS_PATH = "/home/e2e/.config/ypaseo/keys.edn";
const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

const REBIND = `{:normal {"SPC w d" :pane-split-right
          "SPC w v" nil}}
`;

const ONE_PROBLEM = `{:normal {"SPC w d" :pane-split-right
          "SPC w x" :no-such-command}}
`;

const SEVERAL_PROBLEMS = `{:normal {"SPC w d" :pane-split-right
          "SPC w x" :no-such-command
          "SPC w y" :another-missing
          "a b c d e" :pane-close
          "SPC w z" :third-missing}}
`;

const FIXED = `{:normal {"SPC w d" :pane-split-right
          "SPC w x" :pane-close}}
`;

async function seedStorage(page: Page, theme: ThemeName) {
  await page.addInitScript(
    ({ evilOn, themeName }) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: themeName }));
      localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    { evilOn: EVIL_ON, themeName: theme },
  );
}

/** Adds the keymap commands and event to the faked desktop bridge (installLocalDesktopHost). */
async function installKeymapFile(page: Page, text: string) {
  await page.addInitScript(
    ({ path, initial }) => {
      const desktop = window.paseoDesktop;
      if (!desktop) throw new Error("installLocalDesktopHost must run first");
      const keys: KeysStub = { path, text: initial, reads: 0, opens: 0, handlers: new Set() };
      window.__ypaseoEvilKeys = keys;
      const invoke = desktop.invoke;
      desktop.invoke = async (command, args) => {
        if (command === "ypaseo_evil_keymap_read") {
          keys.reads += 1;
          return { path: keys.path, text: keys.text };
        }
        if (command === "ypaseo_evil_keymap_open") {
          keys.opens += 1;
          return undefined;
        }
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
    { path: KEYS_PATH, initial: text },
  );
}

/** Writes the file; `notify` fires the change event as the desktop watcher would. */
async function writeKeys(page: Page, text: string, { notify }: { notify: boolean }) {
  await page.evaluate(
    ({ next, fire }) => {
      const keys = window.__ypaseoEvilKeys;
      if (!keys) throw new Error("keymap stub missing");
      keys.text = next;
      if (fire) for (const handler of keys.handlers) handler({ path: keys.path });
    },
    { next: text, fire: notify },
  );
}

async function stubCounts(page: Page): Promise<{ reads: number; opens: number }> {
  return page.evaluate(() => ({
    reads: window.__ypaseoEvilKeys?.reads ?? -1,
    opens: window.__ypaseoEvilKeys?.opens ?? -1,
  }));
}

function visiblePanes(page: Page): Locator {
  return page.locator('[data-testid^="workspace-pane-"]').filter({ visible: true });
}

function banner(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-keymap-banner");
}

function whichKeyRow(page: Page, key: string): Locator {
  return page
    .getByTestId("ypaseo-evil-which-key")
    .locator(".ev-wk-row")
    .filter({ has: page.locator(".ev-wk-key kbd", { hasText: new RegExp(`^${key}$`) }) });
}

async function press(page: Page, keys: string) {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(key === "SPC" ? "Space" : key);
  }
}

/** Leaves the composer the workspace focused, so plain keys are Normal-mode keys. */
async function toNormal(page: Page) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const text = await page.getByTestId("ypaseo-evil-mode").textContent();
    const selected = await page.locator('[data-ypaseo-evil-selected="true"]').count();
    if (text === "NORMAL" && selected === 0) return;
    await page.keyboard.press("Escape");
  }
  await expect(page.getByTestId("ypaseo-evil-mode")).toHaveText("NORMAL");
}

async function openWorkspace(page: Page, workspaceId: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoWorkspace(page, workspaceId);
  await clickNewChat(page);
  await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
}

async function expectSplit(page: Page, keys: string) {
  const before = await visiblePanes(page).count();
  await press(page, keys);
  await expect(visiblePanes(page)).toHaveCount(before + 1, { timeout: 15_000 });
  await toNormal(page);
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
}

test("evil keys.edn: a user file rebinds and removes keys, and which-key follows", async ({
  page,
}) => {
  await seedStorage(page, "light");
  const workspace = await seedWorkspace({ repoPrefix: "evil-keyfile-rebind-" });
  try {
    await installLocalDesktopHost(page, workspace.repoPath);
    await installKeymapFile(page, REBIND);
    await openWorkspace(page, workspace.workspaceId);
    await expect.poll(async () => (await stubCounts(page)).reads).toBeGreaterThan(0);

    await press(page, "SPC w");
    await expect(page.getByTestId("ypaseo-evil-which-key")).toBeVisible();
    await expect(whichKeyRow(page, "d").locator(".ev-wk-label")).toHaveText("Split right");
    await expect(whichKeyRow(page, "v")).toHaveCount(0);
    await page.keyboard.press("Escape");

    await expectSplit(page, "SPC w d");
    await press(page, "SPC w v");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("SPC w v is undefined");

    // SPC f e d asks the desktop app to open the file.
    await press(page, "SPC f e d");
    await expect.poll(async () => (await stubCounts(page)).opens).toBe(1);
    await expect(banner(page)).toHaveCount(0);
  } finally {
    await workspace.cleanup();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`evil keys.edn (${theme}): a broken file shows the banner and keeps the old keys`, async ({
    page,
  }, testInfo) => {
    await seedStorage(page, theme);
    const workspace = await seedWorkspace({ repoPrefix: `evil-keyfile-banner-${theme}-` });
    try {
      await installLocalDesktopHost(page, workspace.repoPath);
      await installKeymapFile(page, REBIND);
      await openWorkspace(page, workspace.workspaceId);
      await expect.poll(async () => (await stubCounts(page)).reads).toBeGreaterThan(0);

      // A saved file with one problem: the banner names it; the last good keys stay.
      await writeKeys(page, ONE_PROBLEM, { notify: true });
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toContainText(KEYS_PATH);
      await expect(page.getByTestId("ypaseo-evil-keymap-problem")).toHaveText([
        'line 2 (:normal "SPC w x"): no command :no-such-command; SPC h f lists the commands',
      ]);
      await shoot(page, testInfo, `${theme}-banner-one`);
      await expectSplit(page, "SPC w d");
      await press(page, "SPC w v");
      await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("SPC w v is undefined");

      // Several problems: three lines, then a count.
      await writeKeys(page, SEVERAL_PROBLEMS, { notify: true });
      await expect(page.getByTestId("ypaseo-evil-keymap-problem")).toHaveCount(3);
      await expect(banner(page)).toContainText("and 1 more");
      await shoot(page, testInfo, `${theme}-banner-several`);

      // SPC h x hides it; the next save that is still wrong brings it back; so does a click.
      await toNormal(page);
      await press(page, "SPC h x");
      await expect(banner(page)).toHaveCount(0);
      await writeKeys(page, SEVERAL_PROBLEMS, { notify: true });
      await expect(banner(page)).toBeVisible();
      await page.getByTestId("ypaseo-evil-keymap-banner-close").click();
      await expect(banner(page)).toHaveCount(0);

      // Fixed on disk without an event: SPC h r reads it, clears the banner, applies the keys.
      await writeKeys(page, ONE_PROBLEM, { notify: true });
      await expect(banner(page)).toBeVisible();
      await writeKeys(page, FIXED, { notify: false });
      await toNormal(page);
      await press(page, "SPC h r");
      await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("keys.edn reloaded");
      await expect(banner(page)).toHaveCount(0);
      await expectSplit(page, "SPC w d");
      await press(page, "SPC w");
      await expect(whichKeyRow(page, "x").locator(".ev-wk-label")).toHaveText("Close the pane");
      await page.keyboard.press("Escape");
    } finally {
      await workspace.cleanup();
    }
  });
}

test("evil keys.edn: a plain browser has no file, and the file commands say so", async ({
  page,
}) => {
  await seedStorage(page, "light");
  const workspace = await seedWorkspace({ repoPrefix: "evil-keyfile-browser-" });
  try {
    await openWorkspace(page, workspace.workspaceId);
    await press(page, "SPC h r");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("Needs the desktop app");
    await press(page, "SPC f e d");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("Needs the desktop app");
    await expect(banner(page)).toHaveCount(0);
    await expectSplit(page, "SPC w v");
  } finally {
    await workspace.cleanup();
  }
});
