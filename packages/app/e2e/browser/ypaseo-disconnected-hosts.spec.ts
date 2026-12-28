// YPaseo fork: see YPASEO.md (Disconnected hosts). A host the app cannot reach takes the state of
// its agents with it: neither the sidebar, the tab nor the chat may go on saying "working".
import { expect, test } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { installDaemonWebSocketGate } from "../support/helpers/daemon-websocket-gate";
import { seedWorkspace, type SeededWorkspace } from "../support/helpers/seed-client";
import { getServerId } from "../support/helpers/server-id";
import { selectSidebarStatusGrouping } from "../support/helpers/sidebar";
import { waitForSidebarHydration } from "../support/helpers/workspace-ui";

test.describe("YPaseo disconnected hosts", () => {
  let seed: SeededWorkspace;

  test.beforeEach(async () => {
    seed = await seedWorkspace({ repoPrefix: "ypaseo-disconnected-", title: "Working one" });
  });

  test.afterEach(async () => {
    await seed?.cleanup();
  });

  test("agents show as disconnected until the host is back", async ({ page }, testInfo) => {
    const agent = await seed.client.createAgent({
      provider: "mock",
      model: "one-minute-stream",
      modeId: "load-test",
      cwd: seed.repoPath,
      workspaceId: seed.workspaceId,
      title: "Long runner",
    });
    const idle = await seed.client.createWorkspace({
      source: { kind: "directory", path: seed.repoPath, projectId: seed.projectId },
      title: "Idle one",
    });
    if (!idle.workspace) throw new Error(idle.error ?? "Workspace creation failed");
    await seed.client.sendAgentMessage(agent.id, "run");

    const gate = await installDaemonWebSocketGate(page);
    const row = (bucket: string, workspaceId: string) =>
      page
        .getByTestId(`sidebar-status-group-rows-${bucket}`)
        .getByTestId(`sidebar-workspace-row-${getServerId()}:${workspaceId}`);
    await gotoAppShell(page);
    await waitForSidebarHydration(page);
    await selectSidebarStatusGrouping(page);
    await row("running", seed.workspaceId).click();
    await expect(page.getByTestId("turn-working-indicator")).toBeVisible({ timeout: 30_000 });
    await expect(row("done", idle.workspace.id)).toBeVisible();

    await gate.drop();
    await gate.waitForBlockedConnection();
    await expect(row("disconnected", seed.workspaceId)).toBeVisible({ timeout: 15_000 });
    await expect(row("disconnected", idle.workspace.id)).toBeVisible();
    await expect(page.getByTestId("turn-disconnected-note")).toBeVisible();
    await expect(page.getByTestId("turn-working-indicator")).toHaveCount(0);
    await expect(page.getByTestId("status-ring")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("disconnected-wide.png") });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.screenshot({ path: testInfo.outputPath("disconnected-phone.png") });
    await page.setViewportSize({ width: 1280, height: 800 });

    gate.restore();
    await expect(row("running", seed.workspaceId)).toBeVisible({ timeout: 30_000 });
    await expect(row("done", idle.workspace.id)).toBeVisible();
    await expect(page.getByTestId("turn-working-indicator")).toBeVisible();
    await expect(page.getByTestId("disconnected-mark")).toHaveCount(0);
  });
});
