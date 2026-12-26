import { z } from "zod";

/** An app that has connected to this host, or another host linked to it. */
export const knownAppSchema = z.object({
  id: z.string(),
  kind: z.enum(["app", "host"]),
  name: z.string().nullable(),
  platform: z.string().nullable(),
  /** YPaseo's own version, or null for an app that did not tell one (older, or upstream's). */
  yVersion: z.number().int().nullable(),
  paseoVersion: z.string().nullable(),
  /** ISO time. It is the present for a connected app. */
  lastSeen: z.string(),
  connected: z.boolean(),
});

export const listKnownAppsRequest = z.object({
  type: z.literal("daemon.known_apps.list.request"),
  requestId: z.string(),
});
export const listKnownAppsResponse = z.object({
  type: z.literal("daemon.known_apps.list.response"),
  payload: z.object({
    requestId: z.string(),
    yVersion: z.number().int(),
    apps: z.array(knownAppSchema),
  }),
});

export type KnownApp = z.infer<typeof knownAppSchema>;
