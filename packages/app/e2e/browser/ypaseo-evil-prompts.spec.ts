// YPaseo fork: see YPASEO.md. Evil's J and K step through the prompts you sent in the focused chat
// (the chat outline's ticks), from any region, with a count; C-j and C-k step through workspaces.
// A count on G or gg goes to that prompt, counted from the chat's start.
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "../support/fixtures";
import { expectActiveChatOutlinePrompt } from "../support/helpers/chat-outline";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { getServerId } from "../support/helpers/server-id";
import { buildHostWorkspaceRoute } from "../../src/utils/host-routes";

const EVIL_ON = JSON.stringify({ state: { enabled: true }, version: 0 });

function modeBadge(page: Page): Locator {
  return page.getByTestId("ypaseo-evil-mode");
}

/** Backs out of any text box to Normal mode with no cursor. */
async function toNormal(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const text = await modeBadge(page).textContent();
    const cursor = await page.getByTestId("ypaseo-evil-cursor-ring").count();
    if (text === "NORMAL" && cursor === 0) {
      return;
    }
    await page.keyboard.press("Escape");
  }
  await expect(modeBadge(page)).toHaveText("NORMAL");
}

/** The user message bubble of the prompt that starts with this marker. */
function promptBubble(page: Page, marker: string): Locator {
  return page
    .getByText(new RegExp(`^${marker}:`))
    .filter({ visible: true })
    .first();
}

test("evil prompts: J and K step through your prompts from the main area and the sidebar", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript((evilOn) => {
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
    localStorage.setItem("ypaseo-evil-settings", evilOn);
  }, EVIL_ON);
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "evil-prompts-",
    title: "Prompts",
  });
  try {
    // Four prompts, each followed by more output than the window holds, so that each one (the
    // newest too) can be scrolled to the top and become the prompt being read.
    for (let turn = 0; turn < 4; turn++) {
      await agent.client.sendAgentMessage(
        agent.agentId,
        `prompt-${turn}: emit 30 tool agent stream updates`,
      );
      await agent.client.waitForFinish(agent.agentId, 30_000);
    }
    const other = await agent.client.createWorkspace({
      source: { kind: "directory", path: agent.cwd },
      title: "Other",
    });
    expect(other.error).toBeNull();
    const otherRoute = buildHostWorkspaceRoute(getServerId(), other.workspace?.id ?? "");

    await page.setViewportSize({ width: 1280, height: 600 });
    await openAgentRoute(page, { workspaceId: agent.workspaceId, agentId: agent.agentId });
    await expect(modeBadge(page)).toBeVisible({ timeout: 60_000 });
    const rail = page.getByTestId("chat-outline-rail").filter({ visible: true });
    await expect(rail).toBeVisible({ timeout: 30_000 });
    await expect(rail.getByRole("tab")).toHaveCount(4, { timeout: 30_000 });
    await page.mouse.move(5, 595);
    await toNormal(page);
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/^main/);
    const route = new URL(page.url()).pathname;
    const shownPath = () => new URL(page.url()).pathname;

    // From the main area. A count past the oldest prompt stops there and says so.
    await page.keyboard.press("9");
    await page.keyboard.press("Shift+K");
    await expectActiveChatOutlinePrompt(page, 1);
    await expect(page.getByTestId("ypaseo-evil-feedback")).toContainText("No older prompt");
    await expect(promptBubble(page, "prompt-0")).toBeInViewport();
    // J goes to newer prompts, K to older, and the workspace stays.
    await page.keyboard.press("Shift+J");
    await expectActiveChatOutlinePrompt(page, 2);
    await expect(promptBubble(page, "prompt-1")).toBeInViewport();
    await page.keyboard.press("Shift+J");
    await expectActiveChatOutlinePrompt(page, 3);
    await expect(promptBubble(page, "prompt-2")).toBeInViewport();
    await page.keyboard.press("Shift+K");
    await expectActiveChatOutlinePrompt(page, 2);
    expect(shownPath()).toBe(route);

    // A count: 2J goes two prompts on.
    await page.keyboard.press("2");
    await page.keyboard.press("Shift+J");
    await expectActiveChatOutlinePrompt(page, 4);
    await expect(promptBubble(page, "prompt-3")).toBeInViewport();

    // At the newest prompt, J says so and stays.
    await page.keyboard.press("Shift+J");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toContainText("No newer prompt");
    await expectActiveChatOutlinePrompt(page, 4);

    // From the sidebar region: J and K still move in the focused chat.
    await toNormal(page);
    await page.keyboard.press("Alt+1");
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText("sidebar");
    await page.keyboard.press("Shift+K");
    await expectActiveChatOutlinePrompt(page, 3);
    await page.keyboard.press("Shift+K");
    await expectActiveChatOutlinePrompt(page, 2);
    await page.keyboard.press("Shift+J");
    await expectActiveChatOutlinePrompt(page, 3);
    expect(shownPath()).toBe(route);
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText("sidebar");

    // C-j still changes the workspace.
    await toNormal(page);
    await page.keyboard.press("Control+j");
    await expect.poll(shownPath, { timeout: 15_000 }).toBe(otherRoute);

    // A workspace with no chat: J says what it needs and stays.
    await toNormal(page);
    await page.keyboard.press("Shift+J");
    await expect(page.getByTestId("ypaseo-evil-feedback")).toContainText("Needs");
    expect(shownPath()).toBe(otherRoute);
  } finally {
    await agent.cleanup();
  }
});

/** How far the chat transcript is scrolled from its top or its bottom, in pixels. */
function distanceFrom(page: Page, end: "top" | "bottom"): Promise<number> {
  return page.evaluate((side) => {
    const chats = [...document.querySelectorAll<HTMLElement>('[data-testid="agent-chat-scroll"]')];
    const chat = chats.find((element) => element.offsetParent !== null);
    if (!chat) {
      return Number.POSITIVE_INFINITY;
    }
    return side === "top" ? chat.scrollTop : chat.scrollHeight - chat.scrollTop - chat.clientHeight;
  }, end);
}

test("evil prompts: a count on G or gg goes to that prompt; without one they scroll to the ends", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript((evilOn) => {
    localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: "light" }));
    localStorage.setItem("ypaseo-evil-settings", evilOn);
  }, EVIL_ON);
  const agent = await seedMockAgentWorkspace({
    repoPrefix: "evil-prompt-goto-",
    title: "Prompt goto",
  });
  try {
    for (let turn = 0; turn < 4; turn++) {
      await agent.client.sendAgentMessage(
        agent.agentId,
        `prompt-${turn}: emit 30 tool agent stream updates`,
      );
      await agent.client.waitForFinish(agent.agentId, 30_000);
    }
    await page.setViewportSize({ width: 1280, height: 600 });
    await openAgentRoute(page, { workspaceId: agent.workspaceId, agentId: agent.agentId });
    await expect(modeBadge(page)).toBeVisible({ timeout: 60_000 });
    const rail = page.getByTestId("chat-outline-rail").filter({ visible: true });
    await expect(rail.getByRole("tab")).toHaveCount(4, { timeout: 30_000 });
    await page.mouse.move(5, 595);
    await toNormal(page);
    await expect(page.getByTestId("ypaseo-evil-region")).toHaveText(/^main/);

    // 3G: the third prompt.
    await page.keyboard.type("3G");
    await expectActiveChatOutlinePrompt(page, 3);
    await expect(promptBubble(page, "prompt-2")).toBeInViewport();

    // G without a count: the bottom of the chat.
    await page.keyboard.press("Shift+G");
    await expect.poll(() => distanceFrom(page, "bottom")).toBeLessThan(4);

    // 2gg: the second prompt, as 2G would.
    await page.keyboard.type("2gg");
    await expectActiveChatOutlinePrompt(page, 2);
    await expect(promptBubble(page, "prompt-1")).toBeInViewport();

    // gg without a count: the top of the transcript (its loaded window, which need not start at
    // the first prompt).
    await page.keyboard.type("gg");
    await expect.poll(() => distanceFrom(page, "top")).toBeLessThan(4);

    // 99G: past the end, so the last prompt, and it says how many there are.
    await page.keyboard.type("99G");
    await expectActiveChatOutlinePrompt(page, 4);
    await expect(promptBubble(page, "prompt-3")).toBeInViewport();
    await expect(page.getByTestId("ypaseo-evil-feedback")).toContainText(
      "Only 4 prompts: went to the last",
    );
  } finally {
    await agent.cleanup();
  }
});
