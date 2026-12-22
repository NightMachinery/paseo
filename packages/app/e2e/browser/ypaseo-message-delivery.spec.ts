// YPaseo fork: see YPASEO.md (message delivery).
import path from "node:path";
import { expect, test } from "../support/fixtures";
import { seedWorkspace } from "../support/helpers/seed-client";
import { openAgentRoute } from "../support/helpers/mock-agent";

test.use({
  e2eDaemonConfig: {
    version: 1,
    agents: {
      defaultSendBehavior: "steer",
      providers: {
        codex: {
          enabled: true,
          command: [process.execPath, path.resolve("e2e/fixtures/catalog-codex.mjs")],
        },
        claude: { enabled: false },
        copilot: { enabled: false },
        opencode: { enabled: false },
        pi: { enabled: false },
        omp: { enabled: false },
      },
    },
  },
});

for (const phone of [false, true])
  for (const theme of ["light", "dark"]) {
    const name = (phone ? "phone" : "desktop") + "-" + theme;
    test("Message delivery persists at " + name, async ({ page }, info) => {
      test.setTimeout(180000);
      await page.setViewportSize(
        phone ? { width: 390, height: 844 } : { width: 1280, height: 850 },
      );
      await page.addInitScript(
        (color) => localStorage.setItem("@paseo:app-settings", JSON.stringify({ theme: color })),
        theme,
      );
      const workspace = await seedWorkspace({ repoPrefix: "message-delivery-" });
      try {
        const agent = await workspace.client.createAgent({
          provider: "codex",
          cwd: workspace.repoPath,
          workspaceId: workspace.workspaceId,
          title: "Review notes",
          model: "gpt-6.1-sol",
          modeId: "auto",
          initialPrompt: "Get ready to review.",
        });
        await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: agent.id });
        const icon = page.getByTestId("message-delivery-button").filter({ visible: true });
        const row = (id: string) => page.getByTestId("message-delivery-" + id);
        const shot = async (suffix: string) => {
          const file = name + "-" + suffix + ".png";
          await page.screenshot({
            path: process.env.DELIVERY_SHOTS
              ? path.join(process.env.DELIVERY_SHOTS, file)
              : info.outputPath(file),
            animations: "disabled",
          });
        };
        await expect(icon).toHaveCount(0);
        if (phone) {
          await page.getByTestId("workspace-tab-switcher-trigger").click();
          const base = "workspace-tab-menu-agent_" + agent.id;
          await page.getByTestId(base + "-trigger").click();
          await page.getByTestId(base + "-message-delivery").click();
        } else {
          await page
            .getByTestId("workspace-tab-agent_" + agent.id)
            .filter({ visible: true })
            .first()
            .click({ button: "right" });
          await page
            .getByTestId("workspace-tab-context-agent_" + agent.id + "-message-delivery")
            .click();
        }
        await expect(row("agents-default")).toContainText("Default (join the turn)");
        await row("agents-queue").click();
        await expect(row("agents-queue")).toHaveAttribute("aria-checked", "true");
        await row("instant-on").click();
        await expect(row("instant-on")).toHaveAttribute("aria-checked", "true");
        await expect(page.getByText(/Codex could not apply/)).toHaveCount(0);
        await page.reload();
        await expect(icon).toHaveAttribute(
          "aria-label",
          /Wait for the turn to end.*Instant delivery: on/,
          { timeout: 30000 },
        );
        await shot("icon");
        await icon.click();
        for (const id of ["agents-queue", "instant-on"])
          await expect(row(id)).toHaveAttribute("aria-checked", "true");
        await expect(row("instant-off")).toBeInViewport({ ratio: 1 });
        await shot("menu");
        for (const id of ["agents-default", "instant-default"]) {
          await row(id).click();
          await expect(row(id)).toHaveAttribute("aria-checked", "true");
        }
        await page.reload();
        await expect(
          page.getByTestId("message-input-root").filter({ visible: true }).first(),
        ).toBeVisible({ timeout: 30000 });
        await expect(icon).toHaveCount(0);
      } finally {
        await workspace.cleanup();
      }
    });
  }
