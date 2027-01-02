// YPaseo fork: see YPASEO.md. Paseo's own key labels while modal keys are on
// (ypaseo/evil/shortcut-labels.web.ts): a stock shortcut whose key evil reads itself shows evil's
// key for the same action. New workspace shows Cmd+K (Cmd+N goes to an older place); the command
// center shows no key (Cmd+K makes a workspace, and the command center is the keyless
// stock-command-center in M-x). With modal keys off every label is stock, and
// the labels follow the switch without a reload.
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

async function seedStorage(page: Page) {
  await page.addInitScript((evilOn) => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
    localStorage.setItem("ypaseo-evil-settings", evilOn);
  }, EVIL_ON);
}

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

/** The tooltip of the sidebar's New workspace button, which shows its shortcut. */
async function newWorkspaceTooltip(page: Page): Promise<Locator> {
  await page.mouse.move(700, 400);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.getByTestId("sidebar-global-new-workspace").hover();
  return page.getByRole("tooltip");
}

function dialogRow(page: Page, id: string): Locator {
  return page.getByTestId("keyboard-shortcuts-dialog").getByTestId(`shortcut-help-row-${id}`);
}

async function openShortcutsDialog(page: Page): Promise<void> {
  await page.getByTestId("sidebar-help").click();
  await expect(page.getByTestId("sidebar-help-menu")).toBeVisible();
  await page.getByTestId("sidebar-help-shortcuts").click();
  await expect(page.getByTestId("keyboard-shortcuts-dialog")).toBeVisible();
}

async function closeShortcutsDialog(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("keyboard-shortcuts-dialog")).toHaveCount(0);
}

test("evil labels: Paseo's key labels show the keys that work, with modal keys on and off", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await seedStorage(page);
  await gotoAppShell(page);
  await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });

  // On: the sidebar row and the dialog rows show evil's keys.
  let row = await newWorkspaceTooltip(page);
  await expect(row).toContainText("⌘K");
  await expect(row).not.toContainText("⌘N");
  await openShortcutsDialog(page);
  await expect(dialogRow(page, "paseo.workspace.new")).toContainText("⌘K");
  await expect(dialogRow(page, "paseo.workspace.new")).not.toContainText("⌘N");
  await expect(dialogRow(page, "paseo.command-center.toggle")).toBeVisible();
  await expect(dialogRow(page, "paseo.command-center.toggle")).not.toContainText("⌘K");
  await expect(dialogRow(page, "paseo.command-center.toggle")).not.toContainText("SPC");
  await closeShortcutsDialog(page);

  // Paseo's command center (stock-command-center, from M-x): its own entry agrees.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+x");
  await page.getByTestId("ypaseo-evil-mx-input").fill("Paseo's command center");
  await expect(page.getByTestId("ypaseo-evil-mx-row-stock-command-center")).toBeVisible();
  await page.keyboard.press("Enter");
  const entry = page
    .getByTestId("command-center-panel")
    .getByRole("button", { name: /^New workspace/ })
    .first();
  await expect(entry).toBeVisible({ timeout: 10_000 });
  await expect(entry).toContainText("⌘K");
  await page.keyboard.press("Escape");

  // Off (SPC t k): everything is stock again, without a reload.
  await page.keyboard.press("Escape");
  await expect(modeBadge(page)).toHaveText("NORMAL");
  await page.keyboard.press(" ");
  await page.keyboard.press("t");
  await page.keyboard.press("k");
  await expect(modeBadge(page)).toHaveCount(0);
  row = await newWorkspaceTooltip(page);
  await expect(row).toContainText("⌘N");
  await openShortcutsDialog(page);
  await expect(dialogRow(page, "paseo.workspace.new")).toContainText("⌘N");
  await expect(dialogRow(page, "paseo.command-center.toggle")).toContainText("⌘K");
  await closeShortcutsDialog(page);
});
