// YPaseo fork: see YPASEO.md. The guarantees evil keeps for keys it must not take: Escape never
// stops a running agent (C-c in the composer and `, s` do); a non-Latin layout reads keys by their
// position and leaves typing alone; an IME composition is never read; a held key repeats only a
// repeatable command; a native confirmation leaves the region and the selected box as they were;
// and evil's own surfaces sit above stock overlays (Escape closes M-x before a hover card, and M-x
// above a sheet keeps what the user typed while a menu or an untouched sheet is closed first); and
// a key typed the moment stock focuses the composer on its own is read in Normal mode, not typed.
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, getActiveTabTestId, gotoWorkspace } from "../support/helpers/launcher";
import { openAgentRoute, seedRunningMockAgentWorkspace } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { expectComposerText } from "../support/helpers/composer";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

async function seedStorage(page: Page) {
  await page.addInitScript((evilOn) => {
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
    localStorage.setItem("ypaseo-evil-settings", evilOn);
  }, EVIL_ON);
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

function regionLabel(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-region");
}

function palette(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mx");
}

function selectedBoxes(page: Page): Locator {
  return page.locator('[data-ypaseo-evil-selected="true"]');
}

function composerInput(page: Page): Locator {
  return page
    .getByTestId("message-input-root")
    .filter({ visible: true })
    .first()
    .locator("[data-prompt-editor]")
    .first();
}

async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(key === "SPC" ? "Space" : key);
  }
}

async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const text = await modeBadge(page).textContent();
    const selected = await selectedBoxes(page).count();
    if (text === "NORMAL" && selected === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

async function openWorkspace(
  page: Page,
  prefix: string,
  files?: { path: string; content: string }[],
) {
  await seedStorage(page);
  const workspace = await seedWorkspace({
    repoPrefix: prefix,
    repo: files ? { files } : undefined,
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoWorkspace(page, workspace.workspaceId);
  await clickNewChat(page);
  await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
  return workspace;
}

interface SyntheticKey {
  key: string;
  code: string;
  altKey?: boolean;
  isComposing?: boolean;
}

/**
 * A key press as another layout or an IME delivers it: `code` is the physical key, `key` what
 * the layout types. Sent to the focused element; true when something took it (preventDefault).
 */
async function synthKey(page: Page, init: SyntheticKey): Promise<boolean> {
  return page.evaluate((input) => {
    const target = document.activeElement ?? document.body;
    const options = { ...input, bubbles: true, cancelable: true };
    const down = new KeyboardEvent("keydown", options);
    target.dispatchEvent(down);
    target.dispatchEvent(new KeyboardEvent("keyup", options));
    return down.defaultPrevented;
  }, init);
}

// The Russian (ЙЦУКЕН) layout: what each key types.
const RUSSIAN: Readonly<Record<string, SyntheticKey>> = {
  SPC: { key: " ", code: "Space" },
  b: { key: "и", code: "KeyB" },
  d: { key: "в", code: "KeyD" },
  h: { key: "р", code: "KeyH" },
  j: { key: "о", code: "KeyJ" },
  k: { key: "л", code: "KeyK" },
  "M-x": { key: "ч", code: "KeyX", altKey: true },
};

async function russian(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await synthKey(page, RUSSIAN[key]);
  }
}

test("evil guards: Escape never stops a running agent; , s and C-c in the composer do", async ({
  page,
}) => {
  await seedStorage(page);
  const agent = await seedRunningMockAgentWorkspace({
    repoPrefix: "evil-guard-stop-",
    title: "Evil stop guard",
    model: "five-minute-stream",
    initialPrompt: "Keep running.",
  });
  const isRunning = (snapshot: { status: string }) => snapshot.status === "running";
  const isStopped = (snapshot: { status: string }) => snapshot.status !== "running";
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAgentRoute(page, { workspaceId: agent.workspaceId, agentId: agent.agentId });
    await expect(page.getByTestId("ypaseo-evil-status-line")).toBeVisible({ timeout: 30_000 });
    const stopButton = page.locator('[role="button"][aria-label="Stop agent"]').first();
    await expect(stopButton).toBeVisible({ timeout: 30_000 });

    // Escape in Normal mode and out of the composer: the agent keeps running.
    await toNormal(page);
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Escape");
    }
    await composerInput(page).click();
    await expect(modeBadge(page)).toHaveText("INSERT");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1_500);
    await expect(stopButton).toBeVisible();

    // , s in Normal mode stops it.
    await toNormal(page);
    const stoppedByLocalKey = agent.client.waitForAgentUpsert(agent.agentId, isStopped, 30_000);
    await press(page, ", s");
    await stoppedByLocalKey;

    // C-c in the empty composer stops the next turn.
    const runningAgain = agent.client.waitForAgentUpsert(agent.agentId, isRunning, 30_000);
    await agent.client.sendAgentMessage(agent.agentId, "Run again.");
    await runningAgain;
    await composerInput(page).click();
    await expect(modeBadge(page)).toHaveText("INSERT");
    const stoppedByCtrlC = agent.client.waitForAgentUpsert(agent.agentId, isStopped, 30_000);
    await page.keyboard.press("Control+c");
    await stoppedByCtrlC;
    await expect(composerInput(page)).toBeFocused();
  } finally {
    await agent.cleanup();
  }
});

test("evil guards: a non-Latin layout reads keys by position and leaves typing alone; IME is never read", async ({
  page,
}) => {
  const workspace = await openWorkspace(page, "evil-guard-layout-");
  try {
    // M-x on the key that types ч.
    await russian(page, "M-x");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);

    // SPC h k, then j and SPC b d: describe key names what each runs.
    const describe = page.getByTestId("ypaseo-evil-describe-key");
    await russian(page, "SPC h k");
    await expect(describe).toBeVisible();
    await russian(page, "SPC b d");
    await expect(describe.getByTestId("ypaseo-evil-describe-label")).toHaveText("Close the tab");
    await page.keyboard.press("q");
    await russian(page, "SPC h k");
    await russian(page, "j");
    await expect(describe.getByTestId("ypaseo-evil-describe-chord")).toContainText("j");
    await page.keyboard.press("q");
    await expect(describe).toHaveCount(0);

    // SPC b d closes the tab for real.
    const closing = await getActiveTabTestId(page);
    expect(closing).not.toBeNull();
    await russian(page, "SPC b d");
    await expect(page.getByTestId(closing ?? "")).toHaveCount(0);

    // In the composer, the same keys type: evil takes none of them.
    await clickNewChat(page);
    await composerInput(page).click();
    await expect(modeBadge(page)).toHaveText("INSERT");
    for (const key of ["j", "k", "SPC", "b"]) {
      expect(await synthKey(page, RUSSIAN[key])).toBe(false);
    }
    await expect(modeBadge(page)).toHaveText("INSERT");
    await expect(page.getByTestId("ypaseo-evil-which-key")).toHaveCount(0);

    // An IME composition: Alt+x and Escape while composing reach the IME, not evil.
    expect(
      await synthKey(page, { key: "Process", code: "KeyX", altKey: true, isComposing: true }),
    ).toBe(false);
    expect(await synthKey(page, { key: "x", code: "KeyX", altKey: true, isComposing: true })).toBe(
      false,
    );
    await expect(palette(page)).toHaveCount(0);
    expect(await synthKey(page, { key: "Escape", code: "Escape", isComposing: true })).toBe(false);
    await expect(modeBadge(page)).toHaveText("INSERT");
    await expect(composerInput(page)).toBeFocused();
  } finally {
    await workspace.cleanup();
  }
});

test("evil guards: a held j repeats; a held RET runs once", async ({ page }) => {
  const workspace = await openWorkspace(page, "evil-guard-repeat-", [
    { path: "alpha/one.txt", content: "one\n" },
    { path: "beta/two.txt", content: "two\n" },
    { path: "gamma/three.txt", content: "three\n" },
    { path: "delta.txt", content: "delta\n" },
  ]);
  try {
    await press(page, "SPC f t");
    const tree = page.getByTestId("file-explorer-tree-scroll").filter({ visible: true });
    await expect(tree.getByText("alpha", { exact: true })).toBeVisible({ timeout: 30_000 });
    await toNormal(page);
    await page.keyboard.press("Alt+3");
    await expect(page.getByTestId("ypaseo-evil-cursor-ring")).toBeVisible();
    const position = page.getByTestId("ypaseo-evil-position");
    await press(page, "g g");
    await expect(position).toHaveText(/^1\//);

    // Holding j: the first press and two repeats, three rows down.
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.down("j");
    await page.keyboard.up("j");
    await expect(position).toHaveText(/^4\//);

    // Back to alpha, then hold RET: it opens the folder once; the repeat does not close it.
    await press(page, "g g");
    const alphaRow = await page.evaluate(() => {
      const rows = [
        ...document.querySelectorAll<HTMLElement>('[data-testid^="file-explorer-row-"]'),
      ]
        .filter((row) => /^file-explorer-row-\d+$/.test(row.dataset.testid ?? ""))
        .filter((row) => row.getClientRects().length > 0);
      return rows.findIndex((row) => row.innerText.trim() === "alpha");
    });
    expect(alphaRow).toBeGreaterThanOrEqual(0);
    for (let row = 0; row < alphaRow; row++) {
      await page.keyboard.press("j");
    }
    await expect(position).toHaveText(new RegExp(`^${alphaRow + 1}/`));
    await expect(tree.getByText("one.txt", { exact: true })).toHaveCount(0);
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect(tree.getByText("one.txt", { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(tree.getByText("one.txt", { exact: true })).toBeVisible();
  } finally {
    await workspace.cleanup();
  }
});

test("evil guards: a native confirmation leaves the region and the selected box", async ({
  page,
}) => {
  const workspace = await openWorkspace(page, "evil-guard-confirm-");
  try {
    await page.keyboard.press(":");
    await page.getByTestId("ypaseo-evil-mx-input").fill("new terminal");
    await page.keyboard.press("Enter");
    await expect(modeBadge(page)).toHaveText("TERM", { timeout: 15_000 });
    await page.keyboard.press("Control+Backslash");
    await page.keyboard.press("Control+n");
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(selectedBoxes(page)).toHaveCount(1);
    await expect(regionLabel(page)).toContainText("main");
    const terminalTabs = page
      .locator('[data-testid^="workspace-tab-"][data-testid*="terminal"]')
      .filter({ visible: true });
    const terminals = await terminalTabs.count();
    expect(terminals).toBeGreaterThan(0);

    // Cancelled: the tab stays, still Normal in the main region, the terminal still selected. The
    // confirmation blocks the page, so it is answered as it opens.
    const asked: string[] = [];
    page.once("dialog", (dialog) => {
      asked.push(dialog.type());
      void dialog.dismiss();
    });
    await press(page, "SPC b d");
    await expect.poll(() => asked).toEqual(["confirm"]);
    await expect(terminalTabs).toHaveCount(terminals);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(regionLabel(page)).toContainText("main");
    await expect(selectedBoxes(page)).toHaveCount(1);
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("TERM");

    // Accepted: the tab closes; Normal in the main region. The tab shown next has its composer
    // focused by stock, which evil keeps selected rather than entered (a command ends in Normal).
    await page.keyboard.press("Control+Backslash");
    await page.keyboard.press("Control+n");
    page.once("dialog", (dialog) => {
      asked.push(dialog.type());
      void dialog.accept();
    });
    await press(page, "SPC b d");
    await expect.poll(() => asked).toEqual(["confirm", "confirm"]);
    await expect(terminalTabs).toHaveCount(terminals - 1);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(regionLabel(page)).toContainText("main");
    const shown = selectedBoxes(page).filter({ visible: true });
    await expect(shown).toHaveCount(1);
    await expect(shown).toHaveAttribute("data-testid", "message-input-root");
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");
  } finally {
    await workspace.cleanup();
  }
});

/** Focuses the composer the way stock's late autofocus does: from code, with no key or click.
 * In Normal mode evil leaves it again at once (engine/keep-normal.web.ts). */
async function focusComposerFromCode(page: Page): Promise<void> {
  await composerInput(page).evaluate((element) => element.focus());
}

test("evil guards: a key in the moment stock focuses the composer on its own is not typed", async ({
  page,
}) => {
  const workspace = await openWorkspace(page, "evil-guard-late-focus-");
  try {
    const input = composerInput(page);

    // Nothing pressed for a second, then the composer takes focus on its own, and `i` follows at
    // once: the user saw Normal mode, so `i` enters the box instead of typing an "i".
    await page.waitForTimeout(1100);
    await focusComposerFromCode(page);
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");
    await expectComposerText(input, "");

    // However late it comes, a focus nobody asked for leaves Normal mode as it is: the composer
    // is only selected, and a key after it is a Normal-mode key (`i` enters, nothing is typed).
    await page.keyboard.press("Escape");
    await toNormal(page);
    await page.waitForTimeout(1100);
    await focusComposerFromCode(page);
    await page.waitForTimeout(500);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(selectedBoxes(page).filter({ visible: true })).toHaveAttribute(
      "data-testid",
      "message-input-root",
    );
    await page.keyboard.press("i");
    await expect(modeBadge(page)).toHaveText("INSERT");
    await page.keyboard.press("i");
    await expectComposerText(input, "i");

    // A focus the user asked for (`i`) keeps every key typed right after it.
    await input.fill("");
    await page.keyboard.press("Escape");
    await toNormal(page);
    await page.waitForTimeout(1100);
    await page.keyboard.press("i");
    await page.keyboard.type("hello");
    await expectComposerText(input, "hello");
  } finally {
    await workspace.cleanup();
  }
});

test("evil guards: M-x sits above stock overlays", async ({ page }) => {
  const workspace = await openWorkspace(page, "evil-guard-overlay-");
  try {
    // A hover card under M-x: Escape closes M-x and leaves the card.
    const row = page.getByTestId(`sidebar-workspace-row-${getServerId()}:${workspace.workspaceId}`);
    await row.hover();
    const card = page.getByTestId("workspace-hover-card");
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press(":");
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(card).toBeVisible();
    await page.mouse.move(900, 400);
    await expect(card).toHaveCount(0);
    await toNormal(page);

    // A sheet holding typed text stays open under M-x, and the text survives.
    const renameInput = page.getByTestId("workspace-rename-modal-global-input");
    await press(page, "SPC d r");
    // The sheet focuses its field 50 ms after it opens; a person types after that.
    await expect(renameInput).toBeFocused();
    await renameInput.fill("renamed by hand");
    await page.keyboard.press("Alt+x");
    await expect(palette(page)).toBeVisible();
    await expect(renameInput).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(renameInput).toHaveValue("renamed by hand");
    await expect(renameInput).toBeFocused();

    // The same sheet emptied holds nothing: it closes before M-x opens.
    await renameInput.fill("");
    await page.keyboard.press("Alt+x");
    await expect(palette(page)).toBeVisible();
    await expect(renameInput).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await toNormal(page);

    // A menu (the workspace row's, from the sidebar cursor) closes before M-x opens.
    await page.keyboard.press("Alt+1");
    await expect(page.getByTestId("ypaseo-evil-cursor-ring")).toBeVisible();
    await page.keyboard.press("m");
    const menu = page.locator('[data-menu-surface="true"]').filter({ visible: true });
    await expect(menu.first()).toBeVisible();
    await page.keyboard.press(":");
    await expect(palette(page)).toBeVisible();
    await expect(menu).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
  } finally {
    await workspace.cleanup();
  }
});
