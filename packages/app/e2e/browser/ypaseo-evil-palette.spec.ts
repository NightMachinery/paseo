// YPaseo fork: see YPASEO.md. Evil's M-x palette and its four help views: opening from Normal and
// from the composer (focus and caret come back, nothing leaks into the text), orderless
// matching, need pills, amx history order, M-p, a count passed through M-x, the window blur, the
// cheatsheet, the binding list with its filter, describe key and describe command. Evil is off
// by default, so each test seeds its persisted setting before the app loads.
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, getActiveTabTestId, gotoWorkspace } from "../support/helpers/launcher";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { seedWorkspace } from "../support/helpers/seed-client";
import { expectComposerText, selectComposerDraftRange } from "../support/helpers/composer";

type ThemeName = "light" | "dark";

interface KeysStub {
  text: string;
  reads: number;
  handlers: Set<(payload: unknown) => void>;
}

declare global {
  interface Window {
    __ypaseoEvilPalKeys?: KeysStub;
  }
}

const KEYS_PATH = "/home/e2e/.config/ypaseo/keys.edn";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

async function seedStorage(page: Page, theme: ThemeName) {
  await page.addInitScript(
    ({ themeName, evilOn }) => {
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: themeName }));
      localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    { themeName: theme, evilOn: EVIL_ON },
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function composerRoot(page: Page): Locator {
  return page.getByTestId("message-input-root").filter({ visible: true }).first();
}

function composerInput(page: Page): Locator {
  return composerRoot(page).locator("[data-prompt-editor]").first();
}

function visiblePanes(page: Page): Locator {
  return page.locator('[data-testid^="workspace-pane-"]').filter({ visible: true });
}

function palette(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mx");
}

function paletteRows(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mx-list").locator('[data-testid^="ypaseo-evil-mx-row-"]');
}

/** Backs out of any text box to Normal mode with nothing selected. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const text = await modeBadge(page).textContent();
    const selected = await page.locator('[data-ypaseo-evil-selected="true"]').count();
    if (text === "NORMAL" && selected === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // Finished animations: a surface caught in its 80 ms fade-in shows the page through it.
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: "disabled" });
}

async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(key === "SPC" ? "Space" : key);
  }
}

/** Opens M-x with `:`, types a query and runs the first row. */
async function runByName(page: Page, query: string): Promise<void> {
  await page.keyboard.press(":");
  await expect(palette(page)).toBeVisible();
  await page.getByTestId("ypaseo-evil-mx-input").fill(query);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

async function openAgentWorkspace(page: Page, theme: ThemeName, prefix: string) {
  await seedStorage(page, theme);
  const workspace = await seedWorkspace({ repoPrefix: prefix });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoWorkspace(page, workspace.workspaceId);
  await clickNewChat(page);
  await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
  return workspace;
}

for (const theme of ["light", "dark"] as const) {
  test(`evil palette and help views (${theme}): each surface opens, shows and closes`, async ({
    page,
  }, testInfo) => {
    const workspace = await openAgentWorkspace(page, theme, `evil-pal-${theme}-`);
    try {
      await toNormal(page);

      // M-x from Normal: matches highlighted, keys on the right.
      await page.keyboard.press(":");
      await expect(palette(page)).toBeVisible();
      await expect(modeBadge(page)).toHaveText("M-x");
      await page.getByTestId("ypaseo-evil-mx-input").fill("archive");
      await expect(
        page.getByTestId("ypaseo-evil-mx-row-workspace-archive").locator(".ev-pal-hit"),
      ).toHaveText("Archive");
      await shoot(page, testInfo, `${theme}-mx`);
      await page.keyboard.press("Escape");
      await expect(palette(page)).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // The cheatsheet, then TAB to every key.
      await page.keyboard.press("?");
      const cheatsheet = page.getByTestId("ypaseo-evil-cheatsheet");
      await expect(cheatsheet).toBeVisible();
      await expect(modeBadge(page)).toHaveText("HELP");
      await expect(cheatsheet.getByText("Next / previous tab")).toBeVisible();
      await shoot(page, testInfo, `${theme}-cheatsheet`);
      await page.keyboard.press("Tab");
      const bindings = page.getByTestId("ypaseo-evil-bindings");
      await expect(bindings).toBeVisible();
      await expect(bindings.getByTestId("ypaseo-evil-bindings-map-agent")).toBeVisible();
      await shoot(page, testInfo, `${theme}-bindings`);
      await page.keyboard.press("q");
      await expect(bindings).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // Describe key on SPC b d.
      await press(page, "SPC h k");
      const describeKey = page.getByTestId("ypaseo-evil-describe-key");
      await expect(describeKey).toBeVisible();
      await expect(modeBadge(page)).toHaveText("KEY?");
      await press(page, "SPC b d");
      await expect(describeKey.getByTestId("ypaseo-evil-describe-label")).toHaveText(
        "Close the tab",
      );
      await expect(modeBadge(page)).toHaveText("HELP");
      await shoot(page, testInfo, `${theme}-describe-key`);
      await page.keyboard.press("Escape");
      await expect(describeKey).toHaveCount(0);

      // Describe command through its picker.
      await press(page, "SPC h f");
      await expect(palette(page)).toHaveAttribute("data-purpose", "describe");
      await expect(modeBadge(page)).toHaveText("PICK");
      await page.getByTestId("ypaseo-evil-mx-input").fill("describe key");
      await page.keyboard.press("Enter");
      const describeCommand = page.getByTestId("ypaseo-evil-describe-command");
      await expect(describeCommand).toBeVisible();
      await expect(describeCommand.getByTestId("ypaseo-evil-describe-label")).toHaveText(
        "Describe a key",
      );
      await expect(describeCommand.locator(".ev-desc-list")).toContainText("SPC");
      await shoot(page, testInfo, `${theme}-describe-command`);
      await page.keyboard.press("q");
      await expect(describeCommand).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");

      // Which-key folds SPC 1 to SPC 9 into one row.
      await page.keyboard.press("Space");
      const whichKey = page.getByTestId("ypaseo-evil-which-key");
      await expect(whichKey).toBeVisible();
      await expect(whichKey.getByText("Workspace N in the sidebar")).toBeVisible();
      await expect(whichKey.getByText("Workspace 1 in the sidebar")).toHaveCount(0);
      await shoot(page, testInfo, `${theme}-which-key`);
      await page.keyboard.press("Escape");

      // Off a workspace, workspace commands stay listed with a need pill in place of the keys.
      await press(page, "g s");
      await expect.poll(() => new URL(page.url()).pathname).toContain("/settings");
      await toNormal(page);
      await page.keyboard.press(":");
      await page.getByTestId("ypaseo-evil-mx-input").fill("split");
      const split = page.getByTestId("ypaseo-evil-mx-row-pane-split-right");
      await expect(split).toHaveAttribute("data-applies", "false");
      await expect(split.locator(".ev-pal-need")).toHaveText("Needs an open workspace");
      await shoot(page, testInfo, `${theme}-mx-needs`);
      await page.keyboard.press("Escape");
    } finally {
      await workspace.cleanup();
    }
  });
}

test("evil M-x: composer round trip, history order, M-p, a count, the window blur", async ({
  page,
}) => {
  const workspace = await openAgentWorkspace(page, "light", "evil-pal-mx-");
  try {
    // From the composer: nothing leaks, ESC returns focus and the caret.
    await composerInput(page).click();
    await page.keyboard.type("hello world");
    await selectComposerDraftRange(page, 5, 5);
    await page.keyboard.press("Alt+x");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(composerInput(page)).toBeFocused();
    await expect(modeBadge(page)).toHaveText("INSERT");
    await page.keyboard.type("X");
    await expectComposerText(composerInput(page), "helloX world");

    // A window blur leaves M-x open; a half-typed prefix is cancelled by it.
    await page.keyboard.press("Alt+x");
    await expect(palette(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await toNormal(page);
    await page.keyboard.press("Space");
    await expect(page.getByTestId("ypaseo-evil-pending")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(page.getByTestId("ypaseo-evil-pending")).toHaveCount(0);

    // Run two commands by typed words; the most recent leads an empty query.
    const panes = await visiblePanes(page).count();
    await runByName(page, "split right");
    await expect(visiblePanes(page)).toHaveCount(panes + 1, { timeout: 15_000 });
    await toNormal(page);
    await runByName(page, "split down");
    await expect(visiblePanes(page)).toHaveCount(panes + 2, { timeout: 15_000 });
    await toNormal(page);
    await page.keyboard.press(":");
    await expect(paletteRows(page).nth(0)).toHaveAttribute(
      "data-testid",
      "ypaseo-evil-mx-row-pane-split-down",
    );
    await expect(paletteRows(page).nth(1)).toHaveAttribute(
      "data-testid",
      "ypaseo-evil-mx-row-pane-split-right",
    );
    // M-p walks what was typed, newest first; M-n returns to the draft.
    const input = page.getByTestId("ypaseo-evil-mx-input");
    await input.fill("dra");
    await page.keyboard.press("Alt+p");
    await expect(input).toHaveValue("split down");
    await page.keyboard.press("Alt+p");
    await expect(input).toHaveValue("split right");
    await page.keyboard.press("Alt+n");
    await page.keyboard.press("Alt+n");
    await expect(input).toHaveValue("dra");

    await page.keyboard.press("Escape");

    // Stock command-center entries are listed with their tag, and not twice.
    await page.keyboard.press(":");
    await expect(page.locator('[data-testid^="ypaseo-evil-mx-row-stock:"]').first()).toBeVisible();
    await expect(page.getByTestId("ypaseo-evil-mx-row-stock:workspace:tab:next")).toHaveCount(0);
    await expect(page.getByTestId("ypaseo-evil-mx-row-stock:root:settings")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // A count typed before M-x reaches a repeatable command: 2 M-x tab-next moves two tabs.
    await clickNewChat(page);
    await clickNewChat(page);
    await toNormal(page);
    const start = await getActiveTabTestId(page);
    // A tab switch focuses the new tab's composer (stock), so back out between moves.
    for (const keys of ["g t", "g t"]) {
      await press(page, keys);
      await toNormal(page);
    }
    const twoOn = await getActiveTabTestId(page);
    expect(twoOn).not.toBe(start);
    for (const keys of ["g T", "g T"]) {
      await press(page, keys);
      await toNormal(page);
    }
    await expect.poll(() => getActiveTabTestId(page)).toBe(start);
    await page.keyboard.press("2");
    await page.keyboard.press(":");
    await expect(page.getByTestId("ypaseo-evil-mx-prompt")).toHaveText("2 M-x");
    await page.getByTestId("ypaseo-evil-mx-input").fill("tab-next");
    await page.keyboard.press("Enter");
    await expect.poll(() => getActiveTabTestId(page)).toBe(twoOn);

    // Run from where it cannot, a command reports its need on the status line.
    await toNormal(page);
    await press(page, "g s");
    await expect.poll(() => new URL(page.url()).pathname).toContain("/settings");
    await toNormal(page);
    await runByName(page, "split right");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toHaveText("Needs an open workspace");
  } finally {
    await workspace.cleanup();
  }
});

test("evil help views: scroll, filter, describe key cases, return to the prior state", async ({
  page,
}) => {
  const workspace = await openAgentWorkspace(page, "light", "evil-pal-help-");
  try {
    await page.setViewportSize({ width: 1100, height: 560 });
    await toNormal(page);

    // The cheatsheet scrolls by keys and closes back to Normal.
    await page.keyboard.press("?");
    const scroller = page
      .getByTestId("ypaseo-evil-cheatsheet")
      .locator("[data-ypaseo-evil-help-scroll]");
    await expect(scroller).toBeVisible();
    await page.keyboard.press("G");
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press("g");
    await page.keyboard.press("g");
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
    await page.keyboard.press("j");
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press("Control+g");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toHaveCount(0);
    await expect(modeBadge(page)).toHaveText("NORMAL");

    // The binding list: / filters, ESC leaves the filter, j scrolls, q closes.
    await press(page, "SPC h b");
    const bindings = page.getByTestId("ypaseo-evil-bindings");
    await expect(bindings).toBeVisible();
    await page.keyboard.press("/");
    const filter = page.getByTestId("ypaseo-evil-help-filter");
    await expect(filter).toBeFocused();
    await page.keyboard.type("describe");
    await expect(bindings.getByTestId("ypaseo-evil-binding-describe-key")).toBeVisible();
    await expect(bindings.getByTestId("ypaseo-evil-binding-tab-next")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(bindings).toBeVisible();
    await expect(filter).not.toBeFocused();
    await filter.evaluate((element) => {
      if (element instanceof HTMLInputElement) element.blur();
    });
    await page.keyboard.press("q");
    await expect(bindings).toHaveCount(0);

    // Unfiltered, j and C-d scroll the list.
    await press(page, "SPC ?");
    const list = page.getByTestId("ypaseo-evil-bindings").locator("[data-ypaseo-evil-help-scroll]");
    await page.keyboard.press("Control+d");
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ypaseo-evil-bindings")).toHaveCount(0);

    // Describe key: an unbound sequence, the localleader where the tab has no local keys (a
    // draft), then a local key in a terminal tab.
    const describeKey = page.getByTestId("ypaseo-evil-describe-key");
    await press(page, "SPC h k");
    await press(page, "SPC b q");
    await expect(describeKey.getByTestId("ypaseo-evil-describe-unbound")).toHaveText(
      "SPC b q is undefined here",
    );
    await page.keyboard.press("q");
    await press(page, "SPC h k");
    await page.keyboard.press(",");
    await expect(describeKey.getByTestId("ypaseo-evil-describe-unbound")).toHaveText(
      ",: no local keys here",
    );
    await page.keyboard.press("q");
    const draftTab = await getActiveTabTestId(page);
    await runByName(page, "new terminal");
    await expect.poll(() => getActiveTabTestId(page), { timeout: 15_000 }).not.toBe(draftTab);
    // The terminal takes every key; C-\ C-n hands them back.
    await expect(modeBadge(page)).toHaveText("TERM");
    await page.keyboard.press("Control+Backslash");
    await page.keyboard.press("Control+n");
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await press(page, "SPC h k");
    await press(page, ", R");
    await expect(describeKey.getByTestId("ypaseo-evil-describe-label")).toHaveText(
      "Rename the tab",
    );
    await expect(describeKey.getByTestId("ypaseo-evil-describe-map")).toContainText(
      ":terminal-tab",
    );
    // RET opens the command's own card.
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ypaseo-evil-describe-command")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ypaseo-evil-describe-command")).toHaveCount(0);

    // A keyless command says why it has no key.
    await press(page, "SPC h f");
    await page.getByTestId("ypaseo-evil-mx-input").fill("voice-mute-toggle");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ypaseo-evil-describe-keyless")).toContainText("on purpose");
    await page.keyboard.press("Escape");

    // From the composer, a help view run through M-x leaves the composer selected for i.
    await press(page, "g T");
    await expect.poll(() => getActiveTabTestId(page)).toBe(draftTab);
    await toNormal(page);
    await composerInput(page).click();
    await page.keyboard.type("draft");
    await page.keyboard.press("Alt+x");
    await page.getByTestId("ypaseo-evil-mx-input").fill("cheatsheet");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toBeVisible();
    await expectComposerText(composerInput(page), "draft");
    await page.keyboard.press("q");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toHaveCount(0);
    await expect(composerRoot(page)).toHaveAttribute("data-ypaseo-evil-selected", "true");
    await page.keyboard.press("i");
    await expect(composerInput(page)).toBeFocused();
    await expectComposerText(composerInput(page), "draft");
  } finally {
    await workspace.cleanup();
  }
});

/** A keys.edn behind the faked desktop bridge, as ypaseo-evil-keyfile.spec.ts fakes it. */
async function installKeymapFile(page: Page, text: string) {
  await page.addInitScript(
    ({ path, initial }) => {
      const desktop = window.paseoDesktop;
      if (!desktop) throw new Error("installLocalDesktopHost must run first");
      const keys: KeysStub = { text: initial, reads: 0, handlers: new Set() };
      window.__ypaseoEvilPalKeys = keys;
      const invoke = desktop.invoke;
      desktop.invoke = async (command, args) => {
        if (command === "ypaseo_evil_keymap_read") {
          keys.reads += 1;
          return { path, text: keys.text };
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

async function saveKeys(page: Page, text: string): Promise<number> {
  return page.evaluate((next) => {
    const keys = window.__ypaseoEvilPalKeys;
    if (!keys) throw new Error("keymap stub missing");
    const before = keys.reads;
    keys.text = next;
    for (const handler of keys.handlers) handler({});
    return before;
  }, text);
}

async function keyReads(page: Page): Promise<number> {
  return page.evaluate(() => window.__ypaseoEvilPalKeys?.reads ?? -1);
}

const NO_USER_KEYS = "{}\n";
const CLOSE_ON_X = '{:normal {"SPC b d" nil "SPC b x" :tab-close}}\n';

test("evil M-x and help: keys shown follow a keys.edn reload", async ({ page }) => {
  await seedStorage(page, "light");
  const workspace = await seedWorkspace({ repoPrefix: "evil-pal-reload-" });
  try {
    await installLocalDesktopHost(page, workspace.repoPath);
    await installKeymapFile(page, NO_USER_KEYS);
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => keyReads(page)).toBeGreaterThan(0);
    await toNormal(page);

    const closeRow = page.getByTestId("ypaseo-evil-mx-row-tab-close").locator(".ev-pal-keys");
    const closeCard = page
      .getByTestId("ypaseo-evil-cheatsheet")
      .locator(".ev-card-row", { hasText: "Close the tab" });
    async function expectCloseKey(keys: RegExp) {
      await page.keyboard.press(":");
      await page.getByTestId("ypaseo-evil-mx-input").fill("close the tab");
      await expect(closeRow).toHaveText(keys);
      await page.keyboard.press("Escape");
      await page.keyboard.press("?");
      await expect(closeCard).toHaveText(keys);
      await page.keyboard.press("q");
      await expect(page.getByTestId("ypaseo-evil-cheatsheet")).toHaveCount(0);
    }
    await expectCloseKey(/SPC\s*b\s*d/);

    // Saving the file puts the new keys in force; every view shows them.
    const before = await saveKeys(page, CLOSE_ON_X);
    await expect.poll(() => keyReads(page)).toBeGreaterThan(before);
    await toNormal(page);
    await expectCloseKey(/SPC\s*b\s*x/);
    await press(page, "SPC b");
    const whichKey = page.getByTestId("ypaseo-evil-which-key");
    await expect(whichKey.locator(".ev-wk-row", { hasText: "Close the tab" })).toContainText("x");
    await page.keyboard.press("Escape");
    await press(page, "SPC h f");
    await page.getByTestId("ypaseo-evil-mx-input").fill("tab-close");
    await page.keyboard.press("Enter");
    const describe = page.getByTestId("ypaseo-evil-describe-command");
    await expect(describe.locator(".ev-desc-list")).toContainText(/SPC\s*b\s*x/);
    await expect(describe.locator(".ev-desc-list")).not.toContainText(/SPC\s*b\s*d/);
    await page.keyboard.press("q");

    // The cheatsheet footer lists the keymap file's own keys.
    await page.keyboard.press("?");
    await expect(page.getByTestId("ypaseo-evil-cheatsheet-file-hint")).toHaveCount(3);
    await page.keyboard.press("q");
  } finally {
    await workspace.cleanup();
  }
});
