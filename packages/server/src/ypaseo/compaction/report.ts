// YPaseo fork: see YPASEO.md (compaction limits). What an agent that asks is told about a chat.
import { z } from "zod";
import type { AgentCompaction } from "./agents.js";
import type { SessionCompaction } from "./session.js";

const numberSchema = z.object({
  tokens: z.number().optional(),
  source: z.enum(["agent", "workspace-program", "workspace"]).optional(),
});

export const compactionReportSchema = z.object({
  /** The number that counts for the chat and where it comes from; no tokens: the program decides. */
  compactAt: numberSchema,
  /** No tokens: Paseo does not compact after a reply. */
  compactAfterReply: numberSchema,
  /** What the running chat has. It differs from compactAt until its next prompt. */
  inForce: z.number().optional(),
  /** Where the program's own settings would make it compact, as far as they say. */
  programSetting: z.number().optional(),
});

export async function reportCompaction(
  compaction: AgentCompaction,
  /** A loaded agent, or the record of one that is not. */
  agent: {
    provider: string;
    workspaceId?: string;
    labels: Record<string, string>;
    session?: { compaction?: SessionCompaction } | null;
  },
): Promise<z.infer<typeof compactionReportSchema> | undefined> {
  if (!compaction.programOf(agent.provider)) return undefined;
  const session = agent.session?.compaction;
  return {
    compactAt: await compaction.resolve("compactAt", agent),
    compactAfterReply: await compaction.resolve("afterReply", agent),
    ...(session?.limit === undefined ? {} : { inForce: session.limit }),
    ...(session?.own === undefined ? {} : { programSetting: session.own }),
  };
}
