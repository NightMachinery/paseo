// YPaseo fork: see YPASEO.md (compaction limits).
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { getServerId } from "../support/helpers/server-id";
import { openMobileAgentSidebar } from "../support/helpers/sidebar";
import { seedWorkspace } from "../support/helpers/seed-client";
import { openAgentRoute } from "../support/helpers/mock-agent";

test.use({
  e2eDaemonConfig: {
    version: 1,
    agents: {
      providers: {
        codex: {
          enabled: true,
          command: [process.execPath, path.resolve("e2e/fixtures/catalog-codex.mjs")],
        },
        claude: { enabled: true },
        copilot: { enabled: false },
        opencode: { enabled: false },
        pi: { enabled: false },
        omp: { enabled: false },
      },
    },
  },
});

async function openAgentSheet(page: Page, agentId: string, phone: boolean) {
  if (phone) {
    await page.getByTestId("workspace-tab-switcher-trigger").click();
    const base = `workspace-tab-menu-agent_${agentId}`;
    await page.getByTestId(`${base}-trigger`).click();
    await page.getByTestId(`${base}-compaction`).click();
    return;
  }
  await page
    .getByTestId(`workspace-tab-agent_${agentId}`)
    .filter({ visible: true })
    .first()
    .click({ button: "right" });
  await page.getByTestId(`workspace-tab-context-agent_${agentId}-compaction`).click();
}

async function openWorkspaceSheet(page: Page, workspaceId: string, phone: boolean) {
  if (phone) {
    // The panel closes again when the chat finishes opening behind it.
    await expect(async () => {
      if (!(await page.getByTestId("sidebar-sessions").isVisible()))
        await openMobileAgentSidebar(page);
      await page.waitForTimeout(700);
      await expect(page.getByTestId("sidebar-sessions")).toBeInViewport({ ratio: 1, timeout: 500 });
    }).toPass({ timeout: 20000 });
  }
  const key = `${getServerId()}:${workspaceId}`;
  const row = page.getByTestId(`sidebar-workspace-row-${key}`).filter({ visible: true }).first();
  if (phone) {
    await row.hover();
    await page.getByTestId(`sidebar-workspace-kebab-${key}`).filter({ visible: true }).click();
  } else await row.click({ button: "right" });
  await page.getByTestId(`sidebar-workspace-menu-compaction-${key}`).click();
}

for (const phone of [false, true]) {
  const name = phone ? "phone-light" : "desktop-dark";
  test(`Compaction limits for an agent and its workspace at ${name}`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 850 });
    await page.addInitScript(
      (color) => localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: color })),
      phone ? "light" : "dark",
    );
    const shot = (suffix: string) =>
      page.screenshot({
        path: process.env.COMPACTION_SHOTS
          ? path.join(process.env.COMPACTION_SHOTS, `${name}-${suffix}.png`)
          : info.outputPath(`${suffix}.png`),
        animations: "disabled",
      });
    const workspace = await seedWorkspace({ repoPrefix: "compaction-" });
    const { client, workspaceId } = workspace;
    try {
      const agent = await client.createAgent({
        provider: "codex",
        cwd: workspace.repoPath,
        workspaceId,
        title: "Review notes",
        model: "gpt-6.1-sol",
        modeId: "auto",
        initialPrompt: "Get ready to review.",
      });
      const labels = async () => (await client.fetchAgent({ agentId: agent.id }))?.agent.labels;
      await openAgentRoute(page, { workspaceId, agentId: agent.id });
      await expect(page.getByText("Ready to work on this project.")).toBeVisible();

      await openWorkspaceSheet(page, workspaceId, phone);
      const all = page.getByTestId("workspace-compaction-compactAt");
      await expect(page.getByTestId("workspace-compaction-compactAt-default")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.getByTestId("workspace-compaction-compactAt-input").fill("250k");
      await page.getByTestId("workspace-compaction-compactAt-set").click();
      await expect(page.getByTestId("workspace-compaction-compactAt-default")).toHaveAttribute(
        "aria-checked",
        "false",
      );
      await page.getByTestId("workspace-compaction-scope-codex").click();
      await expect(all).toContainText("250k.");
      await page.getByTestId("workspace-compaction-compactAt-input").fill("300k");
      await page.getByTestId("workspace-compaction-compactAt-input").press("Enter");
      await expect(page.getByTestId("workspace-compaction-compactAt-default")).toHaveAttribute(
        "aria-checked",
        "false",
      );
      await shot("workspace");
      const kept = page.getByTestId("workspace-compaction-hearLast");
      await expect(page.getByTestId("workspace-compaction-hearLast-default")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await page.getByTestId("workspace-compaction-hearLast-input").fill("20");
      await page.getByTestId("workspace-compaction-hearLast-set").click();
      await expect(kept).toContainText("Use 0 to 15 minutes.");
      await page.getByTestId("workspace-compaction-hearLast-input").fill("10");
      await page.getByTestId("workspace-compaction-hearLast-set").click();
      await expect(page.getByTestId("workspace-compaction-hearLast-default")).toHaveAttribute(
        "aria-checked",
        "false",
      );
      await shot("workspace-recordings");
      await page.getByTestId("workspace-compaction-scope-claude").click();
      await expect(kept).toHaveCount(0);
      await page.getByTestId("workspace-compaction-compactAt-input").fill("50k");
      await page.getByTestId("workspace-compaction-compactAt-set").click();
      await expect(page.getByTestId("workspace-compaction-compactAt-problem")).toHaveText(
        "Claude cannot compact below 67k tokens.",
      );
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("workspace-compaction-compactAt")).toHaveCount(0);

      if (phone) await openAgentRoute(page, { workspaceId, agentId: agent.id });
      await openAgentSheet(page, agent.id, phone);
      const status = page.getByTestId("compaction-compactAt-status");
      await expect(status.first()).toHaveText("Compacts at 300k, from the workspace.");
      await page.getByTestId("compaction-compactAt-input").fill("120k");
      await page.getByTestId("compaction-compactAt-set").click();
      await expect(status.first()).toHaveText("Compacts at 120k, set for this agent.");
      await expect(status.nth(1)).toHaveText("Applies with its next message.");
      await page.getByTestId("compaction-afterReply-input").fill("90k");
      await page.getByTestId("compaction-afterReply-set").click();
      await expect(page.getByTestId("compaction-afterReply-default")).toHaveAttribute(
        "aria-checked",
        "false",
      );
      await shot("agent");
      expect(await labels()).toMatchObject({
        "ypaseo.compact-at": "120000",
        "ypaseo.compact-after-reply": "90000",
      });

      await client.sendAgentMessage(agent.id, "Go on.");
      await expect(status).toHaveCount(1, { timeout: 30000 });
      await page.getByTestId("compaction-compactAt-default").click();
      await expect(status.first()).toHaveText("Compacts at 300k, from the workspace.");
      await page.getByTestId("compaction-compactAt-none").click();
      await expect(status.first()).toContainText("Codex's own settings");

      await expect(page.getByTestId("compaction-hearLast")).toContainText(
        "The last 10 minutes there.",
      );
      await page.getByTestId("compaction-hearLast-all").click();
      await expect(page.getByTestId("compaction-hearLast-all")).toHaveAttribute(
        "aria-checked",
        "true",
      );
      await shot("agent-recordings");
      await expect
        .poll(async () => (await labels())?.["ypaseo.hear-last"], { timeout: 10000 })
        .toBe("all");
    } finally {
      await workspace.cleanup();
    }
  });
}
