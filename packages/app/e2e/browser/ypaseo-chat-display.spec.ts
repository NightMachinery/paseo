// YPaseo fork: see YPASEO.md (chat display). A chat's own display: set from its menu, by Evil's key
// and by the agent itself, and kept with the agent.
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test, type Page } from "../support/fixtures";
import { expectComposerVisible } from "../support/helpers/composer";
import { getE2EDaemonPort, getE2EMcpRequestInit } from "../support/helpers/daemon-port";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";

const EVIDENCE_DIR = process.env.YPASEO_SPEECH_EVIDENCE_DIR;

test.use({ e2eInjectPaseoTools: true });

async function shot(page: Page, name: string): Promise<void> {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  if (!EVIDENCE_DIR) return;
  await mkdir(EVIDENCE_DIR, { recursive: true });
  await copyFile(path, join(EVIDENCE_DIR, `${name}.png`));
}

async function setOwnDisplay(agentId: string, chatDisplay: string): Promise<void> {
  const mcp = new Client({ name: "chat-display-e2e", version: "1" });
  const url = `http://127.0.0.1:${getE2EDaemonPort()}/_internal/mcp/agents?callerAgentId=${agentId}`;
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: getE2EMcpRequestInit() }),
  );
  try {
    const result = await mcp.callTool({
      name: "update_agent",
      arguments: { agentId, chatDisplay },
    });
    expect(result).not.toMatchObject({ isError: true });
  } finally {
    await mcp.close();
  }
}

for (const phone of [false, true]) {
  const size = phone ? "phone" : "desktop";
  test(`a chat has its own display on the ${size}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.addInitScript(() => {
      // What an earlier version stored by itself: the first start shows everything instead.
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("@paseo:app-settings", JSON.stringify({ chatDisplay: "collapseTurns" }));
      localStorage.setItem("@paseo:settings-migrations", JSON.stringify({ applied: [] }));
      localStorage.setItem(
        "ypaseo-evil-settings",
        JSON.stringify({ state: { enabled: true }, version: 0 }),
      );
    });
    const agent = await seedMockAgentWorkspace({
      repoPrefix: "chat-display-",
      title: "Release notes",
      model: "ten-second-stream",
      initialPrompt: "Collect the changes.",
    });
    const summary = page.getByTestId("turn-summary");
    const row = (value: string) => page.getByTestId(`chat-display-${value}`);
    const openMenu = async () => {
      if (phone) {
        await page.getByTestId("workspace-tab-switcher-trigger").click();
        const base = `workspace-tab-menu-agent_${agent.agentId}`;
        await page.getByTestId(`${base}-trigger`).click();
        await page.getByTestId(`${base}-chat-display`).click();
        return;
      }
      await page
        .getByTestId(`workspace-tab-agent_${agent.agentId}`)
        .filter({ visible: true })
        .first()
        .click({ button: "right" });
      await page.getByTestId(`workspace-tab-context-agent_${agent.agentId}-chat-display`).click();
    };
    try {
      await agent.client.waitForFinish(agent.agentId, 30_000);
      await openAgentRoute(page, agent);
      await expectComposerVisible(page);
      await expect(page.getByTestId("assistant-message").last()).toBeVisible();
      await expect(summary).toHaveCount(0);

      await openMenu();
      await expect(row("default")).toContainText("Default (full)");
      await expect(row("default")).toHaveAttribute("aria-checked", "true");
      await row("collapseTurns").click();
      await expect(row("collapseTurns")).toHaveAttribute("aria-checked", "true");
      await shot(page, `chat-display-${size}`);
      await page.reload();
      await expect(summary).toHaveCount(1, { timeout: 30_000 });

      await setOwnDisplay(agent.agentId, "full");
      await expect(summary).toHaveCount(0);
      if (phone) return;
      await page.getByTestId("agent-chat-scroll").click();
      for (let i = 0; i < 4; i++) {
        if ((await page.getByTestId("ypaseo-evil-mode").textContent()) === "NORMAL") break;
        await page.keyboard.press("Escape");
      }
      await page.keyboard.press(",");
      await page.keyboard.press("v");
      await expect(row("full")).toHaveAttribute("aria-checked", "true");
    } finally {
      await agent.cleanup();
    }
  });
}
