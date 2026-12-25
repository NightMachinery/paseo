// YPaseo fork: see YPASEO.md. Evil's three pickers on the M-x palette: SPC SPC finds workspaces,
// tabs, agents and commands; SPC RET switches workspace; SPC , switches tab. Each opens from Normal
// and (through M-x) from the composer, narrows by two words in any order, goes with RET to the
// place picked in the mode it was opened from, and gives focus and mode back on ESC; the workspace
// picker lists the recently picked first. Screenshots of each, light and dark, at 1440 and 900 px.
// Evil is off by default, so each test seeds its setting on.
import type { Locator, TestInfo } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { clickNewChat, getActiveTabTestId, waitForTabBar } from "../support/helpers/launcher";
import { installLocalDesktopHost } from "../support/helpers/local-desktop-host";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { waitForWorkspaceInSidebar } from "../support/helpers/workspace-ui";
import { buildHostWorkspaceRoute } from "../../src/utils/host-routes";

type ThemeName = "light" | "dark";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

const TITLES = {
  alpha: "Pick alpha",
  beta: "Pick beta",
  gamma: "Pick gamma",
  harbor: "Harbor lights review",
  river: "Quiet river notes",
  kettle: "Copper kettle plan",
} as const;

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

function palette(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mx");
}

function paletteInput(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mx-input");
}

function shownComposer(page: Page): Locator {
  return page.getByTestId("message-input-root").filter({ visible: true }).first();
}

function composerBox(page: Page): Locator {
  return shownComposer(page).locator("textarea").first();
}

function workspaceKey(workspaceId: string): string {
  return `workspace:${getServerId()}:${workspaceId}`;
}

function routeOf(workspaceId: string): RegExp {
  return new RegExp(`${buildHostWorkspaceRoute(getServerId(), workspaceId)}$`);
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: "disabled" });
}

/** Evil's names for keys Playwright names otherwise. */
const KEY_NAMES: Readonly<Record<string, string>> = { SPC: "Space", RET: "Enter" };

async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(KEY_NAMES[key] ?? key);
  }
}

/** Backs out of any text box to Normal mode with nothing selected. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const text = await modeBadge(page).textContent();
    if (text === "NORMAL") {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** The keys of the listed rows, top to bottom. */
async function rowKeys(page: Page): Promise<string[]> {
  return page
    .getByTestId("ypaseo-evil-mx-list")
    .locator(".ev-pal-row")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("data-testid")?.replace("ypaseo-evil-mx-row-", "") ?? ""),
    );
}

/** Opens a picker by its keys from Normal. */
async function openFromNormal(page: Page, keys: string, purpose: string): Promise<void> {
  await press(page, keys);
  await expect(palette(page)).toHaveAttribute("data-purpose", purpose);
  await expect(paletteInput(page)).toBeFocused();
}

/** Opens a picker from the composer: M-x, then the picker's command by name. */
async function openFromComposer(page: Page, name: string, purpose: string): Promise<void> {
  await expect(modeBadge(page)).toHaveText("INSERT");
  await page.keyboard.press("Alt+x");
  await expect(palette(page)).toHaveAttribute("data-purpose", "run");
  await paletteInput(page).fill(name);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveAttribute("data-purpose", purpose);
  await expect(paletteInput(page)).toBeFocused();
}

/** Types two words, expects one row left (the one named, if named) with both words highlighted,
 * and picks it with RET. */
async function pick(page: Page, query: string, key: string | null): Promise<void> {
  await page.keyboard.type(query);
  await expect.poll(() => rowKeys(page)).toHaveLength(1);
  if (key) {
    expect(await rowKeys(page)).toEqual([key]);
  }
  const row = page.getByTestId("ypaseo-evil-mx-list").locator(".ev-pal-row").first();
  await expect(row.locator(".ev-pal-label .ev-pal-hit")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

/** After a pick from Normal: Normal, also once the composer takes focus late. */
async function expectNormalHolds(page: Page): Promise<void> {
  await page.waitForTimeout(400);
  await expect(modeBadge(page)).toHaveText("NORMAL");
  await page.evaluate(() => {
    const boxes = [
      ...document.querySelectorAll<HTMLElement>('[data-testid="message-input-root"] textarea'),
    ];
    boxes.find((box) => box.getClientRects().length > 0)?.focus();
  });
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** After a pick from the composer: Insert in the new place's composer. */
async function expectInsertHolds(page: Page): Promise<void> {
  await expect(modeBadge(page)).toHaveText("INSERT", { timeout: 10_000 });
  await expect(composerBox(page)).toBeFocused();
}

/**
 * Three workspaces (alpha with two titled agents, beta with one, gamma with none) and the app open
 * on alpha's first agent, in Normal mode. Each agent opens as a tab in its workspace.
 */
async function seedPlaces(page: Page, prefix: string) {
  const workspace = await seedWorkspace({ repoPrefix: prefix, title: TITLES.alpha });
  const client = workspace.client;
  const agent = (title: string, workspaceId = workspace.workspaceId) =>
    client.createAgent({
      provider: "mock",
      cwd: workspace.repoPath,
      workspaceId,
      title,
      modeId: "load-test",
      model: "e2e-fast-stream",
    });
  const harbor = await agent(TITLES.harbor);
  await agent(TITLES.river);
  const other = async (title: string) => {
    const created = await client.createWorkspace({
      source: { kind: "directory", path: workspace.repoPath },
      title,
    });
    expect(created.error).toBeNull();
    return created.workspace?.id ?? "";
  };
  const betaId = await other(TITLES.beta);
  const gammaId = await other(TITLES.gamma);
  const kettle = await agent(TITLES.kettle, betaId);
  await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: harbor.id });
  await waitForWorkspaceInSidebar(page, { serverId: getServerId(), workspaceId: gammaId });
  await waitForTabBar(page);
  await expect(modeBadge(page)).toBeVisible({ timeout: 30_000 });
  await expect(shownComposer(page)).toBeVisible({ timeout: 30_000 });
  await toNormal(page);
  return {
    workspace,
    alphaId: workspace.workspaceId,
    betaId,
    gammaId,
    kettleKey: `agent:${getServerId()}:${kettle.id}`,
  };
}

test("evil pickers: SPC SPC, SPC RET and SPC , from Normal and from the composer", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await seedStorage(page, "light");
  await page.setViewportSize({ width: 1440, height: 900 });
  const seeded = await seedPlaces(page, "evil-pickers-");
  const { alphaId, betaId, gammaId } = seeded;
  try {
    // SPC SPC: workspaces, tabs, agents and commands, each tagged; a tab picked by two words.
    await openFromNormal(page, "SPC SPC", "find");
    await expect(modeBadge(page)).toHaveText("FIND");
    const tags = page.getByTestId("ypaseo-evil-mx-list").locator(".ev-pal-tag");
    await expect(tags.first()).toHaveText("workspace");
    await expect(page.getByTestId(`ypaseo-evil-mx-row-${workspaceKey(gammaId)}`)).toBeVisible();
    // M-x's commands are there too, after the places.
    await paletteInput(page).fill("close tab");
    await expect(page.getByTestId("ypaseo-evil-mx-row-tab-close")).toBeVisible();
    await paletteInput(page).fill("");
    const harborTab = await getActiveTabTestId(page);
    // Beta's agent is listed as an agent; alpha's two, open here as tabs, only as tabs.
    await expect(page.getByTestId(`ypaseo-evil-mx-row-${seeded.kettleKey}`)).toBeAttached();
    await pick(page, "river quiet", null);
    await expect.poll(() => getActiveTabTestId(page)).not.toBe(harborTab);
    await expect(page).toHaveURL(routeOf(alphaId));
    await expectNormalHolds(page);
    const riverTab = await getActiveTabTestId(page);

    // SPC ,: the workspace's tabs; the current one is listed but not first.
    await openFromNormal(page, "SPC ,", "tab");
    await expect(modeBadge(page)).toHaveText("PICK");
    expect((await rowKeys(page)).length).toBeGreaterThanOrEqual(2);
    await pick(page, "lights harbor", null);
    await expect.poll(() => getActiveTabTestId(page)).toBe(harborTab);
    await expectNormalHolds(page);

    // ESC from Normal: nothing moved, still Normal.
    await openFromNormal(page, "SPC RET", "workspace");
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await expect(page).toHaveURL(routeOf(alphaId));

    // SPC RET: gamma, then beta, then the order: most recently visited first (gamma, then alpha
    // where the test started), and beta, the current one, not first.
    await openFromNormal(page, "SPC RET", "workspace");
    await expect(page.getByTestId(`ypaseo-evil-mx-row-${workspaceKey(alphaId)}`)).toBeVisible();
    expect((await rowKeys(page))[0]).not.toBe(workspaceKey(alphaId));
    await pick(page, "gamma pick", workspaceKey(gammaId));
    await expect(page).toHaveURL(routeOf(gammaId));
    await page.waitForTimeout(400);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await openFromNormal(page, "SPC RET", "workspace");
    await pick(page, "pick beta", workspaceKey(betaId));
    await expect(page).toHaveURL(routeOf(betaId));
    await page.waitForTimeout(400);
    await expect(modeBadge(page)).toHaveText("NORMAL");
    await openFromNormal(page, "SPC RET", "workspace");
    const order = await rowKeys(page);
    expect(order).toEqual([workspaceKey(gammaId), workspaceKey(alphaId), workspaceKey(betaId)]);
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);

    // SPC SPC lists its workspaces in that same order.
    await openFromNormal(page, "SPC SPC", "find");
    const found = (await rowKeys(page)).filter((key) => key.startsWith("workspace:"));
    expect(found).toEqual(order);
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await waitForTabBar(page);
    if ((await shownComposer(page).count()) === 0) {
      await clickNewChat(page);
    }
    await expect(shownComposer(page)).toBeVisible({ timeout: 15_000 });
    await toNormal(page);

    // From beta's composer: the workspace picker, through M-x, to alpha in Insert.
    await page.keyboard.press("i");
    await openFromComposer(page, "switch workspace", "workspace");
    await pick(page, "alpha pick", workspaceKey(alphaId));
    await expect(page).toHaveURL(routeOf(alphaId));
    await expectInsertHolds(page);

    // The tab picker from the composer, to the river agent's tab in Insert.
    await openFromComposer(page, "switch to a tab", "tab");
    await pick(page, "notes river", null);
    await expect.poll(() => getActiveTabTestId(page)).toBe(riverTab);
    await expectInsertHolds(page);

    // The finder from the composer, to beta's agent in Insert.
    await openFromComposer(page, "find a place", "find");
    await pick(page, "kettle copper", seeded.kettleKey);
    await expect(page).toHaveURL(routeOf(betaId));
    await expectInsertHolds(page);

    // ESC from the composer: focus back in the composer, still Insert.
    await openFromComposer(page, "switch workspace", "workspace");
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await expectInsertHolds(page);
    await expect(page).toHaveURL(routeOf(betaId));

    // A window blur leaves a picker open.
    await page.keyboard.press("Escape");
    await toNormal(page);
    await openFromNormal(page, "SPC SPC", "find");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
  } finally {
    await seeded.workspace.cleanup();
  }
});

/** The faked desk behind the desktop bridge: one node held by an agent the test names. */
async function installDesk(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const desktop = window.paseoDesktop;
    if (!desktop) throw new Error("installLocalDesktopHost must run first");
    const invoke = desktop.invoke;
    desktop.invoke = async (command, args) => {
      if (command !== "ypaseo_desk_nodes") {
        return invoke ? invoke(command, args) : null;
      }
      const nodes = (window as unknown as { deskNodes?: unknown }).deskNodes;
      if (!nodes) throw new Error("agent-desk is not installed on this machine.");
      return nodes;
    };
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`evil insert pickers (${theme}): agent ids, by recency and from the desk`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    await seedStorage(page, theme);
    await installLocalDesktopHost(page, "/tmp");
    await installDesk(page);
    await page.setViewportSize({ width: 1200, height: 900 });
    const seeded = await seedPlaces(page, `evil-insert-id-${theme}-`);
    const kettleId = seeded.kettleKey.split(":").at(-1) ?? "";
    const box = composerBox(page);
    try {
      // From the composer: C-r a, narrowed by title, inserted at the caret; still typing.
      await page.keyboard.press("i");
      await expect(box).toBeFocused();
      await page.keyboard.type("ask  please");
      for (let i = 0; i < " please".length; i++) await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Control+r");
      await page.keyboard.press("a");
      await expect(palette(page)).toHaveAttribute("data-purpose", "agent-id");
      const listed = await rowKeys(page);
      expect(listed).toContain(seeded.kettleKey);
      // The agent being written to is listed, never first.
      await expect(
        page.getByTestId("ypaseo-evil-mx-list").locator(".ev-pal-row").first(),
      ).not.toContainText("this agent");
      await shoot(page, testInfo, `${theme}-agent-id`);
      await pick(page, "kettle copper", seeded.kettleKey);
      await expect(box).toHaveValue(`ask ${kettleId} please`);
      await expectInsertHolds(page);
      await page.keyboard.type("!");
      await expect(box).toHaveValue(`ask ${kettleId}! please`);

      // S-RET inserts and stays for another; ESC goes back to typing.
      await box.fill("");
      await page.keyboard.press("Control+r");
      await page.keyboard.press("a");
      await page.keyboard.type("kettle");
      await expect.poll(() => rowKeys(page)).toEqual([seeded.kettleKey]);
      await page.keyboard.press("Shift+Enter");
      await expect(paletteInput(page)).toHaveValue("");
      await page.keyboard.type(kettleId);
      await expect.poll(() => rowKeys(page)).toEqual([seeded.kettleKey]);
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.press("Escape");
      await expect(box).toHaveValue(`${kettleId} ${kettleId}`);
      await expectInsertHolds(page);

      // From Normal, the desk: the node's agent goes in and the mode stays Normal.
      await box.fill("");
      await toNormal(page);
      await page.evaluate((agentId) => {
        (window as unknown as { deskNodes: unknown }).deskNodes = [
          { path: "demo/kettle/coord", state: "quiet", age: "2h", host: null, agentId },
          { path: "demo/lost/coord", state: "quiet", age: "1m", host: null, agentId: "gone" },
          {
            path: "demo/away/coord",
            state: "active",
            age: "5m",
            host: "other-mac",
            agentId: "far",
          },
        ];
      }, kettleId);
      await openFromNormal(page, "SPC i d", "desk-agent-id");
      await expect
        .poll(() => rowKeys(page))
        .toEqual(["desk:demo/away/coord", "desk:demo/kettle/coord"]);
      await shoot(page, testInfo, `${theme}-desk`);
      await page.keyboard.type("kettle");
      await page.keyboard.press("Enter");
      await expect(palette(page)).toHaveCount(0);
      await expect(box).toHaveValue(kettleId);
      await expectNormalHolds(page);

      // A desk that cannot be read says so and gives the keys back.
      await page.evaluate(() => {
        (window as unknown as { deskNodes: unknown }).deskNodes = null;
      });
      await press(page, "SPC i d");
      await expect(page.getByText(/Could not read the desk: agent-desk is not/)).toBeVisible();
      await expect(palette(page)).toHaveCount(0);
      await expect(modeBadge(page)).toHaveText("NORMAL");
    } finally {
      await seeded.workspace.cleanup();
    }
  });
}

/** Every message box in the page, hidden tabs' too, by its text. */
async function boxTexts(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="message-input-root"] textarea')
    .evaluateAll((boxes) => boxes.map((box) => (box as HTMLTextAreaElement).value));
}

test("evil insert pickers: the id goes where the caret was, also in a box unloaded since", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await seedStorage(page, "light");
  await page.setViewportSize({ width: 1200, height: 900 });
  const seeded = await seedPlaces(page, "evil-insert-caret-");
  const kettleId = seeded.kettleKey.split(":").at(-1) ?? "";
  const box = composerBox(page);
  const goToTab = async (query: string) => {
    const before = await getActiveTabTestId(page);
    await openFromNormal(page, "SPC ,", "tab");
    await pick(page, query, null);
    await expect.poll(() => getActiveTabTestId(page)).not.toBe(before);
    await expectNormalHolds(page);
  };
  const insertKettle = async () => {
    await openFromNormal(page, "SPC i a", "agent-id");
    await pick(page, "kettle copper", seeded.kettleKey);
  };
  try {
    for (const title of ["Tab one spare", "Tab two spare", "Tab three spare"]) {
      await seeded.workspace.client.createAgent({
        provider: "mock",
        cwd: seeded.workspace.repoPath,
        workspaceId: seeded.alphaId,
        title,
        modeId: "load-test",
        model: "e2e-fast-stream",
      });
    }
    const typeAroundCaret = async () => {
      await page.keyboard.press("i");
      await expect(box).toBeFocused();
      await box.fill("");
      await page.keyboard.type("ask  please");
      for (let i = 0; i < " please".length; i++) await page.keyboard.press("ArrowLeft");
      await toNormal(page);
    };

    // A pane keeps three tabs loaded, so visiting three others unloads this one's box.
    await typeAroundCaret();
    await goToTab("one spare");
    await goToTab("two spare");
    await goToTab("three spare");
    await expect.poll(() => boxTexts(page)).not.toContain("ask  please");
    await goToTab("harbor lights");
    await expect(box).toHaveValue("ask  please");
    await insertKettle();
    await expect(box).toHaveValue(`ask ${kettleId} please`);

    // The app started again.
    await typeAroundCaret();
    await page.reload();
    await expect(box).toHaveValue("ask  please", { timeout: 30_000 });
    await toNormal(page);
    await insertKettle();
    await expect(box).toHaveValue(`ask ${kettleId} please`);

    // `i` goes back to typing there too.
    await typeAroundCaret();
    await page.reload();
    await expect(box).toHaveValue("ask  please", { timeout: 30_000 });
    await toNormal(page);
    await page.keyboard.press("i");
    await expect(box).toBeFocused();
    await page.keyboard.type("me");
    await expect(box).toHaveValue("ask me please");

    // With a hidden tab's box before the shown one in the page, and no box left selected.
    await toNormal(page);
    await goToTab("one spare");
    await page.keyboard.press("Escape");
    await toNormal(page);
    await insertKettle();
    await expect(box).toHaveValue(kettleId);
  } finally {
    await seeded.workspace.cleanup();
  }
});

for (const theme of ["light", "dark"] as const) {
  test(`evil pickers (${theme}): screenshots at 1440 and 900 px`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await seedStorage(page, theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    const seeded = await seedPlaces(page, `evil-pickers-shots-${theme}-`);
    try {
      for (const width of [1440, 900]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [keys, purpose] of [
          ["SPC SPC", "find"],
          ["SPC RET", "workspace"],
          ["SPC ,", "tab"],
        ] as const) {
          await openFromNormal(page, keys, purpose);
          await shoot(page, testInfo, `${theme}-${width}-${purpose}`);
          if (purpose === "find") {
            await page.keyboard.type("pick");
            await shoot(page, testInfo, `${theme}-${width}-${purpose}-narrowed`);
          }
          await page.keyboard.press("Escape");
          await expect(palette(page)).toHaveCount(0);
        }
      }
    } finally {
      await seeded.workspace.cleanup();
    }
  });
}
