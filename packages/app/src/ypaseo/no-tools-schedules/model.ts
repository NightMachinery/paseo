import equal from "fast-deep-equal";
import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type {
  NoToolsScheduleConfig,
  ScheduleSummary,
  UpdateScheduleNewAgentConfig,
} from "@getpaseo/protocol/schedule/types";
import { join, split } from "@getpaseo/protocol/ypaseo/command-line";
import type { UpdateScheduleInput } from "@/hooks/use-schedule-mutations";
import type { ScheduleFormState } from "@/schedules/schedule-form-model";
import type { UserModifiedFields } from "@/provider-selection/resolve-agent-form";

export function draftFrom(config?: NoToolsScheduleConfig | null) {
  return {
    enabled: config?.noTools === true,
    before: join(config?.before?.argv ?? []),
    beforeTimeout: String(config?.before?.timeoutSeconds ?? ""),
    answerSchema: config?.answerSchema ? JSON.stringify(config.answerSchema, null, 2) : "",
    after: join(config?.after?.argv ?? []),
    afterTimeout: String(config?.after?.timeoutSeconds ?? ""),
  };
}

type Draft = ReturnType<typeof draftFrom>;
export type TextField = Exclude<keyof Draft, "enabled">;
type Errors = Partial<
  Record<
    TextField | "enabled",
    | "invalidCommand"
    | "invalidTimeout"
    | "missingCommand"
    | "invalidSchema"
    | "missingSchema"
    | "unsupported"
    | "updateHost"
  >
>;

export interface NoToolsState {
  draft: Draft;
  visible: boolean;
  errors: Errors;
  config: NoToolsScheduleConfig;
  providerLabel?: string;
}

export function needsConfirmation(draft: Draft, original?: NoToolsScheduleConfig | null) {
  return Boolean(
    draft.before.trim() ||
    draft.after.trim() ||
    draft.answerSchema.trim() ||
    original?.before ||
    original?.after ||
    original?.answerSchema,
  );
}

export function resolveNoTools(
  draft: Draft,
  supportedHost: boolean,
  entry: ProviderSnapshotEntry | null,
): NoToolsState {
  const errors: Errors = {};
  const config: NoToolsScheduleConfig = {};
  const visible = supportedHost && (entry?.supportsNoTools === true || draft.enabled);
  const state = { draft, visible, errors, config, providerLabel: entry?.label || entry?.provider };
  if (!draft.enabled) return state;
  if (!supportedHost) errors.enabled = "updateHost";
  else if (!entry?.supportsNoTools) errors.enabled = "unsupported";
  config.noTools = true;
  if (draft.answerSchema.trim()) {
    try {
      const value: unknown = JSON.parse(draft.answerSchema);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        config.answerSchema = value as Record<string, unknown>;
      } else errors.answerSchema = "invalidSchema";
    } catch {
      errors.answerSchema = "invalidSchema";
    }
  }
  parseCommands(draft, config, errors);
  if (config.after && !draft.answerSchema.trim()) errors.after = "missingSchema";
  return state;
}

function parseCommands(draft: Draft, config: NoToolsScheduleConfig, errors: Errors) {
  for (const phase of ["before", "after"] as const) {
    const key = `${phase}Timeout` as const;
    const timeout = draft[key].trim();
    if (!draft[phase].trim()) {
      if (timeout) errors[key] = "missingCommand";
      continue;
    }
    if (timeout && (!/^[1-9]\d*$/.test(timeout) || Number(timeout) > 2147483))
      errors[key] = "invalidTimeout";
    try {
      const argv = split(draft[phase]);
      if (!argv[0]?.trim() || argv.some((arg) => arg.includes("\0")))
        errors[phase] = "invalidCommand";
      else config[phase] = timeout ? { argv, timeoutSeconds: Number(timeout) } : { argv };
    } catch {
      errors[phase] = "invalidCommand";
    }
  }
}

type Original = Extract<ScheduleSummary["target"], { type: "new-agent" }>["config"];
type Edits = UserModifiedFields & { isolation: boolean; cadence: boolean };

function selectionPatch(original: Original, state: ScheduleFormState, modified: Edits) {
  const config: UpdateScheduleNewAgentConfig = {};
  if (state.workingDir !== original.cwd) config.cwd = state.workingDir.trim();
  if (modified.provider && state.selectedProvider && state.selectedProvider !== original.provider)
    config.provider = state.selectedProvider;
  if (modified.model && state.selectedModel !== (original.model ?? ""))
    config.model = state.selectedModel || null;
  if (
    modified.thinkingOptionId &&
    state.selectedThinkingOptionId !== (original.thinkingOptionId ?? "")
  )
    config.thinkingOptionId = state.selectedThinkingOptionId || null;
  if (
    state.submitArchiveOnFinish !== undefined &&
    state.submitArchiveOnFinish !== (original.archiveOnFinish ?? true)
  )
    config.archiveOnFinish = state.submitArchiveOnFinish;

  return config;
}

function applyRestrictions(
  config: UpdateScheduleNewAgentConfig,
  original: Original,
  state: ScheduleFormState,
  modified: Edits,
) {
  const next = state.noTools.config;
  if (next.noTools) {
    if (!original.noTools) {
      config.noTools = true;
      config.isolation = "local";
    }
    if (!equal(next.before, original.before)) config.before = next.before ?? null;
    if (!equal(next.after, original.after)) config.after = next.after ?? null;
    if (!equal(next.answerSchema, original.answerSchema))
      config.answerSchema = next.answerSchema ?? null;
  } else {
    if (original.noTools)
      Object.assign(config, { noTools: null, before: null, after: null, answerSchema: null });
    if (modified.modeId && state.selectedMode !== (original.modeId ?? ""))
      config.modeId = state.selectedMode || null;
    if (
      (modified.isolation || config.cwd) &&
      state.submitIsolation !== undefined &&
      state.submitIsolation !== (original.isolation ?? "local")
    )
      config.isolation = state.submitIsolation;
  }
}

// A snapshot can fill empty selections with provider defaults. Only explicit edits
// should materialize those defaults in a stored schedule.
export function editPatch(
  schedule: ScheduleSummary | undefined,
  state: ScheduleFormState,
  modified: Edits,
  maxRuns: number | null,
): UpdateScheduleInput {
  if (schedule?.target.type !== "new-agent") throw new Error("Expected a new-agent schedule");
  const original = schedule.target.config;
  const patch: UpdateScheduleInput = { id: schedule.id };
  const name = state.name.trim() || null;
  if (name !== schedule.name) patch.name = name;
  if (state.prompt !== schedule.prompt) patch.prompt = state.prompt.trim();
  if (modified.cadence && state.submitCadence && !equal(state.submitCadence, schedule.cadence))
    patch.cadence = state.submitCadence;
  if (maxRuns !== schedule.maxRuns) patch.maxRuns = maxRuns;
  const config = selectionPatch(original, state, modified);
  applyRestrictions(config, original, state, modified);
  // No tools hides the mode, and the stored one belongs to the previous provider.
  if (state.noTools.config.noTools && config.provider && original.modeId) config.modeId = null;
  if (Object.keys(config).length) patch.newAgentConfig = config;
  return patch;
}
