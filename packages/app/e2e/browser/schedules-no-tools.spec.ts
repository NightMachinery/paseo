import { seedWorkspace } from "../support/helpers/seed-client";
import path from "node:path";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { test, expect } from "../support/fixtures";
import { connectDaemonClient } from "../support/helpers/daemon-client-loader";
import { projectEquivalenceViewKey } from "../support/helpers/project-view-key";
import { expectSettled } from "../support/helpers/settled";
import { buildSchedulesRoute } from "../../src/utils/host-routes";

test("create a local no-tools schedule, rename it and turn tools back on", async ({ page }) => {
  test.setTimeout(120_000);
  const workspace = await seedWorkspace({ repoPrefix: "no-tools-" });
  const client = await connectDaemonClient<DaemonClient>({ clientIdPrefix: "schedule-no-tools" });
  const name = "Release watch";
  const renamed = "Weekly release watch";
  const schema = { type: "object" };
  const form = page.getByTestId("schedule-form-sheet");
  const toggle = page.getByTestId("schedule-no-tools");
  const submit = page.getByTestId("schedule-form-submit");
  const read = async () =>
    (await client.scheduleList()).schedules.find((s) => s.name === name || s.name === renamed);
  const capture = async (layout: string) => {
    if (layout === "phone") {
      await expectSettled(toggle);
      await page.mouse.move(190, 308);
      await page.mouse.down();
      await page.mouse.move(190, 50, { steps: 20 });
      await page.mouse.up();
    }
    await toggle.evaluate((element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (
          parent.scrollHeight > parent.clientHeight &&
          /auto|scroll/.test(getComputedStyle(parent).overflowY)
        ) {
          parent.scrollTop +=
            element.getBoundingClientRect().top - parent.getBoundingClientRect().top - 12;
          return;
        }
      }
    });
    await expectSettled(toggle);
    await expect(toggle).toBeInViewport();
    await expect(page.getByTestId("schedule-answerSchema")).toHaveCSS("font-family", /mono/i);
    if (process.env.NO_TOOLS_SHOTS)
      await page.screenshot({ path: path.join(process.env.NO_TOOLS_SHOTS, layout + ".png") });
  };
  try {
    await client.patchDaemonConfig({
      providers: {
        "text-only": {
          extends: "acp",
          label: "Text only",
          enabled: true,
          command: [
            process.execPath,
            path.resolve(__dirname, "../support/fixtures/catalog-acp.cjs"),
            "1",
          ],
          options: { noTools: true, supportsMcpServers: false },
        },
      },
    });
    await expect
      .poll(
        async () =>
          (await client.getProvidersSnapshot({ cwd: workspace.repoPath })).entries.find(
            (e) => e.provider === "text-only",
          )?.status,
        { timeout: 30000 },
      )
      .toBe("ready");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(buildSchedulesRoute());
    await page.getByTestId("schedules-empty-new").click();
    await page.getByRole("button", { name: /select project/i }).click();
    await page
      .getByTestId(`schedule-project-option-${projectEquivalenceViewKey(workspace.projectKey)}`)
      .click();
    await page.getByRole("button", { name: /select model/i }).click();
    await page.getByTestId("model-search-input").first().fill("Gemini 3.5 Flash");
    await page
      .getByTestId("combobox-desktop-container")
      .getByText("Gemini 3.5 Flash", { exact: true })
      .first()
      .click();
    await page.getByLabel("Schedule name").fill(name);
    await page.getByLabel("Prompt").fill("Report the latest release.");
    await page.getByTestId("schedule-cadence-preset-trigger").click();
    await page.getByTestId("schedule-cadence-preset-daily-9").click();
    await toggle.click();
    await expect(page.getByTestId("schedule-mode-trigger")).toHaveCount(0);
    await page.getByTestId("schedule-before").fill("printf 'Release notes'");
    await page.getByTestId("schedule-beforeTimeout").fill("30");
    const format = page.getByTestId("schedule-answerSchema");
    await format.fill('{"unknownKeyword":true}');
    await submit.click();
    await expect(form.getByText(/unknownKeyword/)).toBeVisible();
    await format.fill(JSON.stringify(schema, null, 2));
    await page.getByTestId("schedule-after").fill("cat");
    await page.getByTestId("schedule-after").blur();
    await capture("desktop");
    await submit.click();
    await expect(form).toHaveCount(0);
    const created = await read();
    expect(created?.target).toMatchObject({
      type: "new-agent",
      config: {
        provider: "text-only",
        noTools: true,
        isolation: "local",
        before: { argv: ["printf", "Release notes"], timeoutSeconds: 30 },
        after: { argv: ["cat"] },
        answerSchema: schema,
      },
    });
    const row = page.getByTestId("schedule-row-" + created?.id);
    await expect(row).toContainText("No tools");
    await row.click();
    await expect(page.getByTestId("schedule-before")).toHaveValue("printf 'Release notes'");
    await expect(page.getByTestId("schedule-after")).toHaveValue("cat");
    await page.getByLabel("Schedule name").fill(renamed);
    await submit.click();
    await expect(form).toHaveCount(0);
    await expect(row).toContainText(renamed);
    expect((await read())?.target).toEqual(created?.target);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(row.getByText("No tools")).toBeVisible();
    await row.click();
    await expect(page.getByTestId("schedule-after")).toHaveValue("cat");
    await capture("phone");
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("Turn tools back on?");
      await dialog.accept();
    });
    await toggle.click();
    await expect(page.getByTestId("schedule-after")).toHaveCount(0);
    await submit.click();
    await expect(form).toHaveCount(0);
    await expect(row).not.toContainText("No tools");
    const updated = await read();
    expect(updated?.target.type).toBe("new-agent");
    if (updated?.target.type === "new-agent")
      for (const key of ["noTools", "before", "after", "answerSchema"])
        expect(updated.target.config).not.toHaveProperty(key);
  } finally {
    try {
      const current = await read();
      if (current) await client.scheduleDelete({ id: current.id });
      await client.patchDaemonConfig({ removeProviders: ["text-only"] });
    } finally {
      await client.close();
      await workspace.cleanup();
    }
  }
});
