import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, onTestFinished } from "vitest";
import type { StoredSchedule } from "@getpaseo/protocol/schedule/types";
import { DaemonConfigStore } from "../../server/daemon-config-store.js";
import { catalog, parseModel, preferences } from "./models.js";
import { planUpgrades, applyUpgrades } from "./service.js";

const provider = "second";
const old = "claude-opus-5-5";
const model = {
  provider,
  id: "claude-opus-5-6",
  label: "Opus 5.6",
  contextWindowMaxTokens: 1000000,
  thinkingOptions: [{ id: "medium", label: "Medium" }],
  defaultThinkingOptionId: "medium",
};
test("catalog uses numeric versions, known families and context limits", () => {
  const resolve = catalog("claude", [model, { ...model, id: old }]);
  expect(resolve("claude-opus-4-7[1m]")?.model).toEqual(model);
  expect(
    catalog("claude", [{ ...model, contextWindowMaxTokens: 200000 }])("claude-opus-4-7[1m]"),
  ).toBeNull();
  for (const id of [
    "opus",
    "claude-opus-6",
    "claude-opus-5-6",
    "claude-sonnet-5",
    "claude-unknown-1",
  ])
    expect(resolve(id)).toBeNull();
  expect(parseModel("other", old)).toBeNull();
  expect(parseModel("codex", "gpt-6.1")).toBeNull();
  const codex = catalog("codex", [
    { ...model, id: "gpt-5.10-luna" },
    { ...model, id: "gpt-5.9-luna" },
  ]);
  expect(codex("gpt-5.9-luna")?.model.id).toBe("gpt-5.10-luna");
  expect(preferences(codex("gpt-5.9-luna")!, "medium", { service_tier: "priority" })).toMatchObject(
    { patch: { service_tier: "default" } },
  );
  expect(preferences(resolve(old)!, "high", { fast_mode: true })).toMatchObject({
    fastDisabled: true,
    thinkingChange: { from: "high", to: "medium" },
  });
  expect(preferences(resolve(old)!, "medium", {}).patch).toEqual({});
  const sonnet = catalog("claude", [{ ...model, id: "claude-sonnet-5-6" }])("claude-sonnet-5")!;
  expect(preferences(sonnet, "medium", { fast_mode: true }).patch).toEqual({ fast_mode: false });
});

test("rechecks explicit ids, preserves profile order and schedule timing and isolates failures", async () => {
  const home = mkdtempSync(join(tmpdir(), "upgrade-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const profiles = ["one", "two"].map((id) => ({
    id,
    name: id,
    model: old,
    provider,
    notes: "keep",
    options: { fast_mode: true },
  }));
  const config = new DaemonConfigStore(home, {
    mcp: { injectIntoAgents: false },
    browserTools: { enabled: false },
    providers: {},
    metadataGeneration: { providers: [] },
    autoArchiveAfterMerge: false,
    enableTerminalAgentHooks: false,
    appendSystemPrompt: "",
    agentProfiles: profiles,
  });
  const stamp = new Date().toISOString();
  const schedules: StoredSchedule[] = (["active", "paused", "completed"] as const).map(
    (status) => ({
      id: status,
      name: status,
      status,
      target: { type: "new-agent", config: { provider, cwd: home, model: old } },
      prompt: "keep",
      cadence: { type: "every", everyMs: 60000 },
      nextRunAt: status === "active" ? stamp : null,
      createdAt: stamp,
      updatedAt: stamp,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
      runs: [],
    }),
  );
  const original = structuredClone(schedules);
  const records = ["broken", "ok", "archived"].map((id) => ({
    id,
    cwd: home,
    provider,
    config: { model: old },
    createdAt: stamp,
    updatedAt: stamp,
    labels: {},
    metadata: {},
    lastStatus: "closed" as const,
    archivedAt: id === "archived" ? stamp : null,
  }));
  const host: Parameters<typeof planUpgrades>[0] = {
    manager: {
      listAgents: () => [],
      effectiveOptionsFor: (_, options) => options ?? {},
      setAgentModel: async (id, newId) => {
        if (id === "broken") throw new Error("broken");
        records.find((a) => a.id === id)!.config.model = newId!;
      },
    },
    storage: { listAll: async () => records },
    providers: {
      modelUpgradeBase: () => "claude",
      listModels: async () => [model],
      getProviderLabel: () => provider,
    },
    config,
    schedules: {
      list: async () => schedules,
      updateModel: async (id, update) => {
        const index = schedules.findIndex((s) => s.id === id);
        return (schedules[index] = update(schedules[index]));
      },
    },
    profilesAllowed: true,
    schedulesAllowed: true,
  };
  const { preview } = await planUpgrades(host);
  expect(preview.families).toMatchObject([{ provider, family: "opus", closed: 2 }]);
  expect(preview.schedules.map((s) => s.id)).toEqual(["active", "paused"]);
  expect(preview.profiles).toHaveLength(2);
  const families = [{ provider, family: "opus" }];
  const first = await applyUpgrades(host, { families, profileIds: [], scheduleIds: [] });
  expect(first).toMatchObject({ changed: 1, skipped: [{ id: "broken" }] });
  expect(records[2].config.model).toBe(old);
  expect(config.get().agentProfiles).toEqual(profiles);
  expect(schedules).toEqual(original);
  const selection = { families, profileIds: ["two"], scheduleIds: ["active", "completed"] };
  expect(await applyUpgrades(host, selection)).toMatchObject({
    changed: 0,
    profiles: [{ id: "two" }],
    schedules: [{ id: "active" }],
  });
  expect(config.get().agentProfiles).toMatchObject([
    profiles[0],
    { ...profiles[1], model: model.id, options: { fast_mode: false } },
  ]);
  expect(schedules).toEqual([
    {
      ...original[0],
      target: { type: "new-agent", config: { provider, cwd: home, model: model.id } },
    },
    original[1],
    original[2],
  ]);
  expect(await applyUpgrades(host, selection)).toMatchObject({
    changed: 0,
    profiles: [],
    schedules: [],
  });
});
