// YPaseo fork: see YPASEO.md (defaults file, workspace starters). What an installer can prepare for
// somebody else: the first start skips setup, takes the modal keys' default, and opens at a
// program's list. The user's own choice wins later.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "../support/fixtures";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { startIsolatedHostDaemon } from "../support/helpers/isolated-host-daemon";
import { openAppAsNewUser, setupModal } from "../support/helpers/onboarding";
import { openSettingsSection } from "../support/helpers/settings";

const EVIDENCE_DIR = process.env.YPASEO_STARTERS_EVIDENCE_DIR;

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

async function registerRecipes(paseoHome: string): Promise<void> {
  const folder = join(paseoHome, "workspace-starters");
  await mkdir(folder, { recursive: true });
  const items = [{ title: "New bread", cwd: paseoHome, prompt: "Bake." }];
  await writeFile(join(folder, "recipes.json"), JSON.stringify({ title: "Recipes", items }));
}

/** The desktop app with a defaults file, started by the link when there is one. */
async function installDesktop(
  page: Page,
  input: { serverId: string; listen: string | null; defaults: object; link: string | null },
): Promise<void> {
  await page.addInitScript(({ serverId, listen, defaults, link }) => {
    let pending = link;
    let onLink: (() => void) | null = null;
    Object.assign(window, {
      openStarterLink: (id: string) => {
        pending = id;
        onLink?.();
      },
      paseoDesktop: {
        platform: "darwin",
        ypaseoDefaults: encodeURIComponent(JSON.stringify(defaults)),
        invoke: async (command: string) => {
          if (command === "desktop_daemon_status" || command === "start_desktop_daemon") {
            return {
              serverId,
              status: "running",
              listen,
              hostname: null,
              pid: null,
              home: "",
              version: null,
              desktopManaged: true,
              error: null,
            };
          }
          if (command === "ypaseo_evil_keymap_read") return { path: "/keys.edn", text: "{}" };
          if (command !== "ypaseo_take_starter_link") return null;
          const id = pending;
          pending = null;
          return id;
        },
        getPendingOpenProject: async () => null,
        events: {
          on: async (event: string, handler: () => void) => {
            if (event === "ypaseo-starter-link") onLink = handler;
            return () => undefined;
          },
        },
      },
    });
  }, input);
}

const openLink = (page: Page, id: string) =>
  page.evaluate(
    (starter) =>
      (window as unknown as { openStarterLink: (id: string) => void }).openStarterLink(starter),
    id,
  );

/** A desktop start always begins at home, so settings are reached by hand. */
async function openChatSettings(page: Page): Promise<void> {
  await openSettings(page);
  await openSettingsSection(page, "chat");
}

/** Screens left behind stay mounted, so there can be more than one. */
const visibleTrigger = (page: Page) =>
  page.getByTestId("new-workspace-project-picker-trigger").filter({ visible: true });

const breadItem = (page: Page) => page.getByTestId("ypaseo-starter-item-recipes-0");

test("a prepared first start opens at the program's list, without setup", async ({ page }) => {
  test.setTimeout(120_000);
  const host = await startIsolatedHostDaemon("srv_ypaseo_installer");
  try {
    await registerRecipes(host.paseoHome);
    await installDesktop(page, {
      serverId: host.serverId,
      listen: `127.0.0.1:${host.port}`,
      defaults: { setupDone: true },
      link: "recipes",
    });
    await openAppAsNewUser(page, host);
    await expect(breadItem(page)).toContainText("New bread", { timeout: 60_000 });
    await expect(setupModal(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/new/);
    await shot(page, "installer-first-start");

    // Later links work too: with the screen open, from elsewhere, and for a program that is gone.
    await page.keyboard.press("Escape");
    await expect(breadItem(page)).toHaveCount(0);
    await openLink(page, "recipes");
    await expect(breadItem(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(breadItem(page)).toHaveCount(0);
    await openSettings(page);
    await expect(page).toHaveURL(/\/settings/);
    await openLink(page, "recipes");
    await expect(breadItem(page)).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await page.getByTestId("sidebar-global-new-workspace").click();
    await expect(page).toHaveURL(/\/new$/);
    await openLink(page, "recipes");
    await expect(breadItem(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await openLink(page, "not-there");
    await visibleTrigger(page).click();
    await expect(page.getByText("Recipes", { exact: true })).toBeVisible();
    await expect(breadItem(page)).toHaveCount(0);
  } finally {
    await host.close();
  }
});

test("a default for modal keys holds until the user chooses", async ({ page }) => {
  test.setTimeout(120_000);
  const serverId = process.env.E2E_SERVER_ID!;
  await installDesktop(page, { serverId, listen: null, defaults: { modalKeys: true }, link: null });
  await gotoAppShell(page);
  await openChatSettings(page);
  const toggle = page.getByTestId("ypaseo-evil-toggle");
  await expect(toggle).toBeChecked({ timeout: 30_000 });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await openChatSettings(page);
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await expect(toggle).not.toBeChecked();
});
