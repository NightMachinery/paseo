import type {
  ModelUpgradePreview,
  ModelUpgradeResult,
  ModelUpgradeSelection,
  SessionInboundMessage,
  SessionOutboundMessage,
} from "@getpaseo/protocol/messages";
import type { AgentManager } from "../../server/agent/agent-manager.js";
import type { AgentStorage } from "../../server/agent/agent-storage.js";
import type { ProviderSnapshotManager } from "../../server/agent/provider-snapshot-manager.js";
import type { DaemonConfigStore } from "../../server/daemon-config-store.js";
import type { ScheduleService } from "../../server/schedule/service.js";
import { catalog, modelOf, parseModel, preferences, type Upgrade } from "./models.js";

interface Host {
  manager: Pick<AgentManager, "listAgents" | "setAgentModel" | "effectiveOptionsFor">;
  storage: Pick<AgentStorage, "listAll">;
  providers: Pick<ProviderSnapshotManager, "listModels" | "getProviderLabel" | "modelUpgradeBase">;
  schedules: Pick<ScheduleService, "list" | "updateModel">;
  config: Pick<DaemonConfigStore, "get" | "patch">;
  profilesAllowed: boolean;
  schedulesAllowed: boolean;
}
type Family = ModelUpgradePreview["families"][number];
const key = (p: string, f: string) => JSON.stringify([p, f]);
const describe = (model: Upgrade["model"]) => ({ id: model.id, label: model.label });

async function candidates(host: Host) {
  const { manager } = host;
  const records = await host.storage.listAll();
  const agents = new Map(
    records
      .filter((a) => !a.archivedAt && !a.internal)
      .map((a) => [a.id, { id: a.id, provider: a.provider, model: modelOf(a), live: false }]),
  );
  const archived = new Set(records.filter((a) => a.archivedAt).map((a) => a.id));
  for (const agent of manager.listAgents()) {
    if (!agent.internal && !archived.has(agent.id))
      agents.set(agent.id, {
        id: agent.id,
        provider: agent.provider,
        model: agent.config.model ?? agent.runtimeInfo?.model ?? undefined,
        live: agent.lifecycle !== "closed",
      });
  }
  return agents;
}

export async function planUpgrades(host: Host, selection?: ModelUpgradeSelection) {
  const { manager, providers } = host;
  const preview: ModelUpgradePreview = {
    families: [],
    profiles: [],
    schedules: [],
    unavailable: [],
  };
  const chosen = selection && new Set(selection.families.map((f) => key(f.provider, f.family)));
  const agents = await candidates(host);
  const profiles = host.profilesAllowed ? (host.config.get().agentProfiles ?? []) : [];
  const schedules = (host.schedulesAllowed ? await host.schedules.list() : []).flatMap((s) =>
    s.status !== "completed" && s.target.type === "new-agent" ? [{ s, c: s.target.config }] : [],
  );

  const needed = new Map<string, string>();
  function consider(provider: string, id?: string | null) {
    const base = providers.modelUpgradeBase(provider);
    if (!base || !id) return;
    const parsed = parseModel(base, id);
    if (parsed && (!chosen || chosen.has(key(provider, parsed.family)))) needed.set(provider, base);
  }
  for (const a of agents.values()) consider(a.provider, a.model);
  for (const p of profiles) consider(p.provider, p.model);
  for (const { c } of schedules) consider(c.provider, c.model);
  const catalogs = new Map<string, ReturnType<typeof catalog>>();
  await Promise.all(
    Array.from(needed, async ([provider, base]) => {
      try {
        const models = await providers.listModels({ provider, wait: true });
        catalogs.set(provider, catalog(base, models));
      } catch {
        preview.unavailable.push(provider);
      }
    }),
  );
  const groups = new Map<string, Family>();
  function resolve(provider: string, id?: string | null) {
    const target = catalogs.get(provider)?.(id);
    if (!target) return null;
    const { family, model } = target;
    const k = key(provider, family);
    if (chosen && !chosen.has(k)) return null;
    let group = groups.get(k);
    if (!group) {
      group = {
        provider,
        providerLabel: providers.getProviderLabel(provider),
        family,
        label: family[0].toUpperCase() + family.slice(1),
        latest: describe(model),
        models: [],
        live: 0,
        closed: 0,
      };
      groups.set(k, group);
    }
    return { target, group };
  }
  const changes: Array<{ id: string; provider: string; target: Upgrade }> = [];
  for (const a of agents.values()) {
    const match = resolve(a.provider, a.model);
    if (!match) continue;
    const { target, group } = match;
    group[a.live ? "live" : "closed"]++;
    const old = group.models.find((m) => m.id === a.model);
    if (old) old.count++;
    else group.models.push({ ...target.current, count: 1 });
    changes.push({ id: a.id, provider: a.provider, target });
  }
  function item(
    id: string,
    name: string,
    provider: string,
    target: Upgrade,
    thinking?: string,
    options?: Record<string, unknown>,
  ) {
    const { thinkingChange, fastDisabled } = preferences(
      target,
      thinking,
      manager.effectiveOptionsFor(provider, options),
    );
    return {
      id,
      name,
      provider,
      family: target.family,
      current: target.current,
      latest: describe(target.model),
      thinkingChange,
      fastDisabled,
    };
  }
  for (const p of profiles) {
    const match = resolve(p.provider, p.model);
    if (match)
      preview.profiles.push(
        item(p.id, p.name, p.provider, match.target, p.thinkingOptionId, p.options),
      );
  }
  for (const { s, c } of schedules) {
    const match = resolve(c.provider, c.model);
    if (match)
      preview.schedules.push({
        ...item(
          s.id,
          s.name ?? s.id,
          c.provider,
          match.target,
          c.thinkingOptionId,
          c.providerOptions,
        ),
        paused: s.status === "paused",
        nextRunAt: s.nextRunAt,
      });
  }
  preview.families = Array.from(groups.values()).sort(
    (a, b) => a.provider.localeCompare(b.provider) || a.family.localeCompare(b.family),
  );
  return { preview, changes, resolve };
}

export async function applyUpgrades(host: Host, selection: ModelUpgradeSelection) {
  if (selection.profileIds.length && !host.profilesAllowed)
    throw new Error("Cannot manage profiles");
  if (selection.scheduleIds.length && !host.schedulesAllowed)
    throw new Error("Cannot manage schedules");
  const { preview, changes, resolve } = await planUpgrades(host, selection);
  const result: ModelUpgradeResult = {
    changed: 0,
    profiles: [],
    schedules: [],
    skipped: preview.unavailable.map((id) => ({
      kind: "provider",
      id,
      reason: "Catalog unavailable",
    })),
  };
  function skip(kind: ModelUpgradeResult["skipped"][number]["kind"], id: string, error: unknown) {
    result.skipped.push({
      kind,
      id,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  for (const { id, provider, target } of changes) {
    try {
      await host.manager.setAgentModel(id, target.model.id, {
        expectedProvider: provider,
        upgrade: target,
      });
      result.changed++;
    } catch (error) {
      skip("agent", id, error);
    }
  }
  function update(
    provider: string,
    model?: string,
    thinking?: string,
    options?: Record<string, unknown>,
  ) {
    const match = resolve(provider, model);
    if (!match) throw new Error("No longer eligible");
    const { target } = match;
    const { thinkingChange, fastDisabled, patch } = preferences(
      target,
      thinking,
      host.manager.effectiveOptionsFor(provider, options),
    );
    return {
      fields: {
        model: target.model.id,
        ...(thinkingChange ? { thinkingOptionId: thinkingChange.to ?? undefined } : {}),
      },
      options: fastDisabled ? { ...options, ...patch } : undefined,
    };
  }
  const ids = new Set(selection.profileIds);
  if (ids.size) {
    const changed: ModelUpgradeResult["profiles"] = [];
    try {
      await host.config.patch((current) => {
        const agentProfiles = (current.agentProfiles ?? []).map((p) => {
          if (!ids.delete(p.id)) return p;
          try {
            const next = update(p.provider, p.model, p.thinkingOptionId, p.options);
            changed.push({ id: p.id, name: p.name });
            return Object.assign({}, p, next.fields, next.options ? { options: next.options } : {});
          } catch (error) {
            skip("profile", p.id, error);
            return p;
          }
        });
        return changed.length ? { agentProfiles } : {};
      });
      result.profiles = changed;
    } catch (error) {
      for (const p of changed) skip("profile", p.id, error);
    }
    for (const id of ids) skip("profile", id, "Profile not found");
  }
  for (const id of new Set(selection.scheduleIds)) {
    try {
      if (!preview.schedules.some((s) => s.id === id)) throw new Error("Schedule not eligible");
      const saved = await host.schedules.updateModel(id, (s) => {
        if (s.status === "completed" || s.target.type !== "new-agent")
          throw new Error("Schedule no longer eligible");
        const c = s.target.config;
        const next = update(c.provider, c.model, c.thinkingOptionId, c.providerOptions);
        return {
          ...s,
          target: {
            ...s.target,
            config: {
              ...c,
              ...next.fields,
              ...(next.options ? { providerOptions: next.options } : {}),
            },
          },
        };
      });
      result.schedules.push({ id, name: saved.name ?? id });
    } catch (error) {
      skip("schedule", id, error);
    }
  }
  return result;
}

export async function modelUpgradeRequest(
  msg: Extract<
    SessionInboundMessage,
    { type: "agent.models.preview_upgrades.request" | "agent.models.apply_upgrades.request" }
  >,
  host: Host,
): Promise<SessionOutboundMessage> {
  const { requestId } = msg;
  if (msg.type === "agent.models.preview_upgrades.request")
    return {
      type: "agent.models.preview_upgrades.response",
      payload: { requestId, ...(await planUpgrades(host)).preview },
    };
  return {
    type: "agent.models.apply_upgrades.response",
    payload: { requestId, ...(await applyUpgrades(host, msg)) },
  };
}
