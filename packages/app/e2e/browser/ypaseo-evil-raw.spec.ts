// YPaseo fork: see YPASEO.md. Evil's raw surfaces: a terminal, a source file with the editor's
// vim mode on, and a browser tab's page. Each takes every plain key and Escape itself, shows its
// badge, and hands the keys back on `C-\ C-n`, staying selected for `i`.
//
// The browser harness has no Electron webview. The page test stands one in: a <webview> element
// the app treats as the focused page, and the faked desktop bridge, which records the key policy
// the app publishes and delivers the keys a real page would hand over. It checks the app's half
// (the published prefixes, reading the handed-over chord); the desktop half (the guest preload and
// the main process matching that policy) is stock code covered by the desktop package's tests.
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { openFileExplorer, openFileFromExplorer } from "../support/helpers/file-explorer";
import { seedWorkspace } from "../support/helpers/seed-client";
import { terminalVisibleText } from "../support/helpers/terminal-probes";

interface PolicyPrefix {
  code: string;
  control: boolean;
}

interface PageKeysStub {
  policies: { prefixes: PolicyPrefix[] }[];
  handlers: Set<(payload: unknown) => void>;
}

declare global {
  interface Window {
    __ypaseoEvilPageKeys?: PageKeysStub;
  }
}

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });
const FAKE_BROWSER_ID = "evil-raw-page";

async function seedStorage(page: Page, { vim }: { vim: boolean }) {
  await page.addInitScript(
    ({ evilOn, vimKeybindings }) => {
      localStorage.setItem(
        "@paseo:app-settings",
        JSON.stringify({ theme: "light", vimKeybindings }),
      );
      localStorage.setItem("ypaseo-evil-settings", evilOn);
    },
    { evilOn: EVIL_ON, vimKeybindings: vim },
  );
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function selectedBoxes(page: Page): Locator {
  return page.locator('[data-ypaseo-evil-selected="true"]');
}

async function runByName(page: Page, query: string): Promise<void> {
  await page.keyboard.press(":");
  await page.getByTestId("ypaseo-evil-mx-input").fill(query);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("ypaseo-evil-mx")).toHaveCount(0);
}

async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if ((await modeBadge(page).textContent()) === "NORMAL") {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** The exit chord, typed on the keyboard. */
async function exitChord(page: Page): Promise<void> {
  await page.keyboard.press("Control+Backslash");
  await page.keyboard.press("Control+n");
}

test("evil raw surfaces: a terminal keeps plain keys and Escape; C-\\ C-n hands them back", async ({
  page,
}) => {
  await seedStorage(page, { vim: false });
  const workspace = await seedWorkspace({ repoPrefix: "evil-raw-term-" });
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    await runByName(page, "new terminal");
    await expect(modeBadge(page)).toHaveText("TERM", { timeout: 15_000 });

    // Letters evil binds in Normal (j, g, SPC) go to the shell, and Escape stays in the terminal.
    await page.keyboard.type("echo jg evilraw");
    await page.keyboard.press("Escape");
    await expect(modeBadge(page)).toHaveText("TERM");
    await page.keyboard.press("Enter");
    await expect.poll(() => terminalVisibleText(page), { timeout: 15_000 }).toContain("jg evilraw");
    await expect(page.getByTestId("ypaseo-evil-which-key")).toHaveCount(0);

    // C-\ C-n: Normal, the terminal selected; i goes back into it.
    await exitChord(page);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(selectedBoxes(page)).toHaveCount(1);
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("TERM");
    await page.keyboard.type("echo back");
    await page.keyboard.press("Enter");
    await expect.poll(() => terminalVisibleText(page), { timeout: 15_000 }).toContain("back");
  } finally {
    await workspace.cleanup();
  }
});

test("evil raw surfaces: the editor's vim mode keeps Escape; C-\\ C-n hands keys back", async ({
  page,
}) => {
  await seedStorage(page, { vim: true });
  const workspace = await seedWorkspace({
    repoPrefix: "evil-raw-editor-",
    repo: { files: [{ path: "notes.ts", content: "const one = 1;\nconst two = 2;\n" }] },
  });
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoWorkspace(page, workspace.workspaceId);
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
    await openFileExplorer(page);
    await openFileFromExplorer(page, "notes.ts");
    const source = page.getByTestId("file-source-editor").filter({ visible: true });
    await source.locator(".cm-line").first().click();
    await expect(modeBadge(page)).toHaveText("EDITOR");
    const bar = page.getByTestId("file-panel-bar").filter({ visible: true });
    const text = source.locator(".cm-content");

    // Vim reads 0, i, the typed text and Escape; evil reads none of them. After Escape, x is
    // vim's delete (the Z goes again), so Escape reached vim and left it in its Normal mode.
    await page.keyboard.press("0");
    await page.keyboard.press("i");
    await page.keyboard.type("Z");
    await expect(text).toContainText("Zconst one");
    await page.keyboard.press("Escape");
    await expect(modeBadge(page)).toHaveText("EDITOR");
    await page.keyboard.press("x");
    await expect(text).not.toContainText("Z");
    await expect(text).toContainText("const one = 1;");
    // j moves vim's cursor, not evil's.
    await page.keyboard.press("j");
    await expect(bar).toContainText(/Ln 2, Col \d+/);

    await exitChord(page);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(selectedBoxes(page)).toHaveCount(1);
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("EDITOR");
  } finally {
    await workspace.cleanup();
  }
});

/** Records the published key policy and the page-key subscription on the faked desktop bridge. */
async function installPageKeys(page: Page) {
  await page.addInitScript(() => {
    const desktop = window.paseoDesktop;
    if (!desktop) throw new Error("installLocalDesktopHost must run first");
    const keys: PageKeysStub = { policies: [], handlers: new Set() };
    window.__ypaseoEvilPageKeys = keys;
    const on = desktop.events?.on;
    desktop.events = {
      on: async (event, handler) => {
        if (event === "browser-shortcut-input") {
          keys.handlers.add(handler);
          return () => {
            keys.handlers.delete(handler);
          };
        }
        return on ? on(event, handler) : () => undefined;
      },
    };
    Object.assign(desktop, {
      browser: {
        setShortcutPolicy: async (policy: { prefixes: PolicyPrefix[] }) => {
          keys.policies.push(policy);
        },
      },
    });
  });
}

/** The keys the page hands over now: "Control+Backslash" for each prefix in the last policy. */
async function handedOver(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const last = window.__ypaseoEvilPageKeys?.policies.at(-1);
    return (last?.prefixes ?? [])
      .filter((prefix) => prefix.control)
      .map((prefix) => `Control+${prefix.code}`);
  });
}

/** A key the page hands over, as the desktop app delivers it. */
async function pageKey(page: Page, key: string, code: string) {
  await page.evaluate(
    ({ browserId, key: pressed, code: physical }) => {
      for (const handler of window.__ypaseoEvilPageKeys?.handlers ?? []) {
        handler({
          browserId,
          key: pressed,
          code: physical,
          alt: false,
          control: true,
          meta: false,
          shift: false,
        });
      }
    },
    { browserId: FAKE_BROWSER_ID, key, code },
  );
}

test("evil raw surfaces: a browser page hands over C-\\ C-n and nothing else of evil's", async ({
  page,
}) => {
  await seedStorage(page, { vim: false });
  const workspace = await seedWorkspace({ repoPrefix: "evil-raw-page-" });
  try {
    await installLocalDesktopHost(page, workspace.repoPath);
    await installPageKeys(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoWorkspace(page, workspace.workspaceId);
    await clickNewChat(page);
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
    await toNormal(page);

    // Idle, the page hands over C-\ (and stock's own shortcuts), never C-n.
    await expect.poll(() => handedOver(page)).toContain("Control+Backslash");
    expect(await handedOver(page)).not.toContain("Control+KeyN");

    // The page in focus: the WEB badge.
    await page.evaluate(() => {
      const pane = document.querySelector('[data-testid^="workspace-pane-"]');
      const view = document.createElement("webview");
      view.setAttribute("tabindex", "0");
      view.setAttribute("data-testid", "evil-raw-fake-webview");
      view.style.cssText = "display:block;width:200px;height:120px";
      pane?.appendChild(view);
      view.focus();
    });
    const view = page.getByTestId("evil-raw-fake-webview");
    await expect(view).toBeFocused();
    await expect(modeBadge(page)).toHaveText("WEB");

    // C-\ from the page: half typed, so C-n is handed over too until the chord ends.
    await pageKey(page, "\\", "Backslash");
    await expect.poll(() => handedOver(page)).toContain("Control+KeyN");
    await expect(modeBadge(page)).toHaveText("WEB");
    await pageKey(page, "n", "KeyN");
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(view).toHaveAttribute("data-ypaseo-evil-selected", "true");
    await expect.poll(() => handedOver(page)).not.toContain("Control+KeyN");

    // i goes back into the page.
    await page.keyboard.press("i");
    await expect(view).toBeFocused();
    await expect(modeBadge(page)).toHaveText("WEB");

    // The chord typed in the app's own window works the same way; with evil off, the page hands
    // over nothing of evil's.
    await exitChord(page);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await runByName(page, "toggle modal keys");
    await expect.poll(() => handedOver(page)).not.toContain("Control+Backslash");
  } finally {
    await workspace.cleanup();
  }
});
