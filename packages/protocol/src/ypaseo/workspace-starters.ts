import { z } from "zod";

/** What a starter sets on the new chat. The New workspace form decides what is left out. */
export const starterAgentSchema = z.object({
  provider: z.string().optional(),
  model: z.string().optional(),
  thinkingOptionId: z.string().optional(),
  modeId: z.string().optional(),
  /** A name from CHAT_DISPLAY_CHOICES; a host may know more of them than an app. */
  chatDisplay: z.string().optional(),
  /** A name from FOLLOW_REPLY_CHOICES. */
  followReply: z.string().optional(),
});

export const starterItemSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  cwd: z.string(),
  /** ISO time, shown as "2 hours ago". */
  usedAt: z.string().optional(),
  prompt: z.string().optional(),
  /** The item's own settings laid over the starter's. */
  agent: starterAgentSchema,
});

export const workspaceStarterSchema = z.object({
  /** The name of its file, without `.json`. */
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  icon: z.string().optional(),
  items: z.array(starterItemSchema),
  /** Why the starter's command gave no items. */
  error: z.string().nullable(),
});

export const listStartersRequest = z.object({
  type: z.literal("workspace.starters.list.request"),
  requestId: z.string(),
});
export const listStartersResponse = z.object({
  type: z.literal("workspace.starters.list.response"),
  payload: z.object({ requestId: z.string(), starters: z.array(workspaceStarterSchema) }),
});

export type StarterAgent = z.infer<typeof starterAgentSchema>;
export type StarterItem = z.infer<typeof starterItemSchema>;
export type WorkspaceStarter = z.infer<typeof workspaceStarterSchema>;
