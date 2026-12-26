import { z } from "zod";

/** A node of agent-desk whose work is not finished, with the Paseo agent that holds it. */
export const deskNodeSchema = z.object({
  /** project/run/role, as the desk shows it. */
  path: z.string(),
  /** The desk's word for it: "waiting on you", "active" or "quiet". */
  state: z.string(),
  /** Since the node's last event, as the desk prints it ("42m"). */
  age: z.string(),
  /** The desk's name for the machine the node is on, or null for the one that answers. */
  host: z.string().nullable(),
  agentId: z.string(),
});

export const listDeskNodesRequest = z.object({
  type: z.literal("desk.nodes.list.request"),
  requestId: z.string(),
});
export const listDeskNodesResponse = z.object({
  type: z.literal("desk.nodes.list.response"),
  payload: z.object({
    requestId: z.string(),
    nodes: z.array(deskNodeSchema),
    /** Why the desk could not be read. */
    error: z.string().nullable(),
  }),
});

export type DeskNode = z.infer<typeof deskNodeSchema>;
