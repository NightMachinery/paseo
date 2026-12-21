import type { AgentModelDefinition as Model } from "../../server/agent/agent-sdk-types.js";
import type { StoredAgentRecord } from "../../server/agent/agent-storage.js";
import { claudeManifestModelSupportsFastMode } from "../../server/agent/providers/claude/model-manifest.js";

export function parseModel(base: string, id: string) {
  if (base === "claude") {
    const match =
      /^claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:-(\d{1,3}))?(?:-\d{8})?(?:\[1m\])?$/.exec(
        id,
      );
    if (match) return { family: match[1], version: [Number(match[2]), Number(match[3] ?? 0)] };
  }
  if (base === "codex") {
    const match = /^gpt-(\d+(?:\.\d+)*)-([a-z][a-z0-9]*)$/.exec(id);
    if (match) return { family: match[2], version: match[1].split(".").map(Number) };
  }
  return null;
}
function compare(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}
function windowSize(model: Model) {
  return model.contextWindowMaxTokens ?? (model.id.endsWith("[1m]") ? 1000000 : 0);
}
export function catalog(base: string, models: Model[]) {
  const latest = new Map<string, { model: Model; version: number[] }>();
  for (const model of models) {
    const parsed = parseModel(base, model.id);
    if (!parsed || model.isSelectable === false) continue;
    const { family, version } = parsed;
    const best = latest.get(family);
    const diff = best ? compare(version, best.version) : 1;
    if (diff > 0 || (best && diff === 0 && windowSize(model) > windowSize(best.model)))
      latest.set(family, { model, version });
  }
  return (id: string | null | undefined) => {
    if (!id) return null;
    const parsed = parseModel(base, id);
    if (!parsed) return null;
    const target = latest.get(parsed.family);
    if (!target || compare(target.version, parsed.version) <= 0) return null;
    if (id.endsWith("[1m]") && windowSize(target.model) < 1000000) return null;
    return {
      base,
      family: parsed.family,
      current: { id, label: models.find((m) => m.id === id)?.label ?? id },
      model: target.model,
    };
  };
}
export type Upgrade = NonNullable<ReturnType<ReturnType<typeof catalog>>>;
type Options = Record<string, unknown>;
export function preferences(
  target: Upgrade,
  thinking: string | null | undefined,
  options: Options = {},
) {
  const { model, base } = target;
  const nextThinking =
    thinking && !model.thinkingOptions?.some((o) => o.id === thinking)
      ? (model.defaultThinkingOptionId ??
        model.thinkingOptions?.find((o) => o.isDefault)?.id ??
        null)
      : (thinking ?? null);
  const tiers = model.metadata?.serviceTiers;
  const tier = options.service_tier;
  const fastDisabled =
    base === "claude"
      ? options.fast_mode === true && !claudeManifestModelSupportsFastMode(model.id)
      : (tier === "priority" || tier === "fast") &&
        !(Array.isArray(tiers) && tiers.some((id) => id === "priority" || id === "fast"));
  const off = base === "claude" ? { fast_mode: false } : { service_tier: "default" };
  const patch: Options = fastDisabled ? off : {};
  return {
    fastDisabled,
    patch,
    thinkingChange:
      thinking && nextThinking !== thinking ? { from: thinking, to: nextThinking } : undefined,
  };
}
export function modelOf(record: StoredAgentRecord) {
  const persisted: unknown = record.persistence?.metadata?.model;
  return (
    record.config?.model ??
    record.runtimeInfo?.model ??
    (typeof persisted === "string" ? persisted : undefined)
  );
}
export function upgradeStored(
  record: StoredAgentRecord,
  target: Upgrade,
  effective: Options,
): StoredAgentRecord {
  const metadata = record.persistence?.metadata;
  const thinking =
    record.config?.thinkingOptionId ??
    record.runtimeInfo?.thinkingOptionId ??
    (typeof metadata?.thinkingOptionId === "string" ? metadata.thinkingOptionId : undefined);
  const { patch, fastDisabled, thinkingChange } = preferences(target, thinking, effective);
  const fields = {
    model: target.model.id,
    ...(thinkingChange ? { thinkingOptionId: thinkingChange.to } : {}),
  };
  const extra = { ...record.runtimeInfo?.extra };
  delete extra.runtimeModel;
  return {
    ...record,
    config: {
      ...record.config,
      ...fields,
      ...(fastDisabled ? { providerOptions: { ...record.config?.providerOptions, ...patch } } : {}),
    },
    runtimeInfo: {
      provider: record.provider,
      sessionId: record.persistence?.sessionId ?? null,
      ...record.runtimeInfo,
      ...fields,
      ...(record.runtimeInfo?.extra ? { extra } : {}),
    },
    persistence: record.persistence
      ? { ...record.persistence, metadata: { ...metadata, ...fields } }
      : record.persistence,
    // Controls describe choices available on the old model. A resumed session supplies fresh ones.
    controls: record.controls?.filter(
      (control) => control.key !== "fast_mode" && control.key !== "service_tier",
    ),
  };
}
