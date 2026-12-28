import { expect, test, vi } from "vitest";
import type { NoToolsScheduleConfig } from "@getpaseo/protocol/schedule/types";
import { openScheduleForm } from "@/schedules/schedule-form-model";

const host = {
  serverId: "local",
  label: "Local",
  noToolsSchedules: true,
  supportsWorkspaceMultiplicity: true,
};
const entry = {
  provider: "mock",
  label: "Mock",
  status: "ready" as const,
  enabled: true,
  supportsNoTools: true,
  models: [{ provider: "mock", id: "test", label: "Test", isDefault: true }],
  modes: [{ id: "default", label: "Default" }],
};
const saved = {
  noTools: true,
  before: { argv: ["printf", "two words"], timeoutSeconds: 30 },
  after: { argv: ["cat"] },
  answerSchema: { type: "object" },
};
function edit(config: NoToolsScheduleConfig = saved) {
  const model = openScheduleForm({
    mode: "edit",
    hosts: [host],
    defaults: { projectTargets: [] },
    schedule: {
      id: "s",
      serverId: "local",
      name: "Watch",
      prompt: "Read",
      cadence: { type: "cron", expression: "0 9 * * *" },
      target: { type: "new-agent", config: { cwd: "/project", provider: "mock", ...config } },
      status: "active",
      createdAt: "",
      updatedAt: "",
      nextRunAt: null,
      lastRunAt: null,
      pausedAt: null,
      expiresAt: null,
      maxRuns: null,
    },
  });
  model.applyProviderSnapshot("local", { entries: [entry] });
  return model;
}

test("a rename preserves implicit defaults, commands, limits and schema", () => {
  const model = edit();
  expect(model.getState().noTools.draft.before).toBe("printf 'two words'");
  expect(model.getState().canSubmit).toBe(true);
  model.setName("New");
  expect(model.getEditPatch(null)).toStrictEqual({ id: "s", name: "New" });
});

test("another provider does not inherit the hidden mode of the previous one", () => {
  const model = edit({ ...saved, modeId: "bypass" } as NoToolsScheduleConfig);
  const other = { ...entry, provider: "other", label: "Other" };
  model.applyProviderSnapshot("local", {
    entries: [entry, { ...other, models: [{ ...entry.models[0], provider: "other" }] }],
  });
  model.setModel("other", "test");
  expect(model.getEditPatch(null).newAgentConfig).toMatchObject({
    provider: "other",
    model: "test",
    modeId: null,
  });
});

test.each([
  { noTools: true, before: saved.before },
  { noTools: true, answerSchema: saved.answerSchema },
  saved,
])("cancel preserves the draft and confirm clears the four fields together", async (config) => {
  const model = edit(config);
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const original = model.getState().noTools.draft;
  await model.setNoTools(false, confirm);
  expect(confirm).toHaveBeenCalledOnce();
  expect(model.getState().noTools.draft).toEqual(original);
  expect(model.getEditPatch(null)).toStrictEqual({ id: "s" });
  await model.setNoTools(false, confirm);
  expect(model.getState().noTools.draft.enabled).toBe(false);
  expect(model.getEditPatch(null)).toStrictEqual({
    id: "s",
    newAgentConfig: { noTools: null, before: null, after: null, answerSchema: null },
  });
  await model.setNoTools(true, confirm);
  expect(model.getState().noTools.draft.before).toBe("");
  expect(model.getState().noTools.draft.answerSchema).toBe("");
});

test("no confirmation for an empty draft, including a new unsaved toggle", async () => {
  const model = edit({});
  const confirm = vi.fn();
  expect(model.getState().noTools.draft.enabled).toBe(false);
  await model.setNoTools(true, confirm);
  await model.setNoTools(false, confirm);
  expect(confirm).not.toHaveBeenCalled();
  expect(model.getEditPatch(null)).toStrictEqual({ id: "s" });
});

test("preserves equivalent quoting and schema formatting and patches only changed fields", () => {
  const model = edit();
  model.setNoToolsText("before", 'printf "two words"');
  model.setNoToolsText("answerSchema", '{"type":"object"}');
  model.setNoToolsText("afterTimeout", "9");
  expect(model.getEditPatch(null)).toStrictEqual({
    id: "s",
    newAgentConfig: { after: { argv: ["cat"], timeoutSeconds: 9 } },
  });
  model.setNoToolsText("afterTimeout", "");
  model.setNoToolsText("after", "");
  model.setNoToolsText("answerSchema", "");
  expect(model.getEditPatch(null)).toStrictEqual({
    id: "s",
    newAgentConfig: { answerSchema: null, after: null },
  });
});

test("gates the switch on host and provider, keeps it available to fix an unsupported selection", async () => {
  const model = edit({});
  model.applyHosts([{ ...host, noToolsSchedules: false }]);
  expect(model.getState().noTools.visible).toBe(false);
  model.applyHosts([host]);
  const unsupported = { ...entry, supportsNoTools: false };
  model.applyProviderSnapshot("local", { entries: [unsupported] });
  expect(model.getState().noTools.visible).toBe(false);
  model.applyProviderSnapshot("local", { entries: [entry] });
  expect(model.getState().noTools.visible).toBe(true);
  await model.setNoTools(true, vi.fn());
  model.applyProviderSnapshot("local", { entries: [unsupported] });
  expect(model.getState().noTools).toMatchObject({
    visible: true,
    providerLabel: "Mock",
    errors: { enabled: "unsupported" },
  });
  expect(model.getState().canSubmit).toBe(false);
  await model.setNoTools(false, vi.fn());
  expect(model.getState().canSubmit).toBe(true);
});

test("enabling hides mode and worktree and always submits local", async () => {
  const model = edit({});
  model.applyProjectTargets([
    {
      optionId: "project:a",
      serverId: "local",
      serverName: "Local",
      projectViewKey: "a",
      projectName: "Project",
      cwd: "/project",
      isGit: true,
    },
  ]);
  model.setIsolation("worktree");
  expect(model.getState().disclosure).toMatchObject({
    showModeField: true,
    showIsolationField: true,
  });
  await model.setNoTools(true, vi.fn());
  expect(model.getState().disclosure).toMatchObject({
    showModeField: false,
    showIsolationField: false,
  });
  expect(model.getState().effectiveIsolation).toBe("local");
  model.applyHosts([{ ...host, supportsWorkspaceMultiplicity: false }]);
  expect(model.getState().submitIsolation).toBe("local");
  expect(model.getEditPatch(null)).toStrictEqual({
    id: "s",
    newAgentConfig: { noTools: true, isolation: "local" },
  });
});

test.each([
  ["before", "cat '", "invalidCommand"],
  ["after", 'cat "', "invalidCommand"],
  ["after", "cat", "missingSchema"],
  ["answerSchema", "{", "invalidSchema"],
  ["answerSchema", "[]", "invalidSchema"],
  ["answerSchema", "null", "invalidSchema"],
  ["afterTimeout", "30", "missingCommand"],
  ["beforeTimeout", "0", "invalidTimeout"],
  ["beforeTimeout", "2147484", "invalidTimeout"],
] as const)("blocks invalid %s (%s) with an inline error", (key, value, error) => {
  const model = edit({ noTools: true, before: { argv: ["cat"] } });
  model.setNoToolsText(key, value);
  expect(model.getState().noTools.errors[key]).toBe(error);
  expect(model.getState().canSubmit).toBe(false);
  model.setNoToolsText(key, "");
  expect(model.getState().canSubmit).toBe(true);
});

test("keeps the draft and daemon refusal visible", () => {
  const model = edit();
  model.setSubmitError("Unknown schema keyword");
  expect(model.getState().submitError).toBe("Unknown schema keyword");
  expect(model.getState().noTools.config).toEqual(saved);
});
