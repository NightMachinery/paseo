import { z } from "zod";

const family = z.object({ provider: z.string(), family: z.string() });
const model = z.object({ id: z.string(), label: z.string() });
const item = family.extend({
  id: z.string(),
  name: z.string(),
  current: model,
  latest: model,
  thinkingChange: z.object({ from: z.string(), to: z.string().nullable() }).optional(),
  fastDisabled: z.boolean(),
});
const selection = z.object({
  families: z.array(family),
  profileIds: z.array(z.string()),
  scheduleIds: z.array(z.string()),
});
const preview = z.object({
  families: z.array(
    family.extend({
      providerLabel: z.string(),
      label: z.string(),
      latest: model,
      live: z.number(),
      closed: z.number(),
      models: z.array(model.extend({ count: z.number() })),
    }),
  ),
  profiles: z.array(item),
  schedules: z.array(item.extend({ paused: z.boolean(), nextRunAt: z.string().nullable() })),
  unavailable: z.array(z.string()),
});
const changed = z.object({ id: z.string(), name: z.string() });
const result = z.object({
  changed: z.number(),
  profiles: z.array(changed),
  schedules: z.array(changed),
  skipped: z.array(
    z.object({
      kind: z.enum(["agent", "profile", "schedule", "provider"]),
      id: z.string(),
      reason: z.string(),
    }),
  ),
});
export type ModelUpgradeSelection = z.infer<typeof selection>;
export type ModelUpgradePreview = z.infer<typeof preview>;
export type ModelUpgradeResult = z.infer<typeof result>;
export const previewRequest = z.object({
  type: z.literal("agent.models.preview_upgrades.request"),
  requestId: z.string(),
});
export const previewResponse = z.object({
  type: z.literal("agent.models.preview_upgrades.response"),
  payload: preview.extend({ requestId: z.string() }),
});
export const applyRequest = selection.extend({
  type: z.literal("agent.models.apply_upgrades.request"),
  requestId: z.string(),
});
export const applyResponse = z.object({
  type: z.literal("agent.models.apply_upgrades.response"),
  payload: result.extend({ requestId: z.string() }),
});
