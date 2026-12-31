// YPaseo fork: see YPASEO.md (compaction limits). Gives each chat the number that counts for it,
// at the start of a turn, so a change to the agent or its workspace needs nobody to tell the chat.
import type { Logger } from "pino";
import type { ManagedAgent } from "../../server/agent/agent-manager.js";
import type { AgentStreamEvent, AgentTimelineItem } from "../../server/agent/agent-sdk-types.js";
import {
  COMPACTION_PROGRAMS,
  type CompactionField,
  type CompactionProgram,
  resolveCompaction,
  type ResolvedCompaction,
} from "@getpaseo/protocol/ypaseo/compaction";
import type { SessionCompaction } from "./session.js";

interface CompactedAgent {
  id: string;
  provider: string;
  workspaceId?: string;
  labels: Record<string, string>;
  session: { compaction?: SessionCompaction };
  runtimeInfo?: { extra?: Record<string, unknown> } & object;
}

/** What Claude and Codex both take as "compact now". */
export const COMPACT_PROMPT = "/compact";

export interface CompactionStatus {
  program: CompactionProgram;
  limit?: number;
  own?: number;
  /** Background work kept the chat from being reopened, so the earlier limit still counts. */
  waiting?: true;
}

export class AgentCompaction {
  private readonly waiting = new Set<string>();
  /** Agents whose running turn is a compaction Paseo started. Nobody is told that it finished. */
  private readonly quiet = new Set<string>();
  /** Agents whose last turn was such a compaction. */
  private readonly endedQuiet = new Set<string>();

  constructor(
    private readonly deps: {
      baseProvider(provider: string): string | null | undefined;
      logger(): Logger;
    },
  ) {}

  workspaceMetadata: (workspaceId: string) => Promise<Record<string, unknown> | undefined> =
    async () => undefined;

  programs(providers: Iterable<string>): Record<string, CompactionProgram> {
    const programs: Record<string, CompactionProgram> = {};
    for (const provider of providers) {
      const program = this.programOf(provider);
      if (program) programs[provider] = program;
    }
    return programs;
  }

  programOf(provider: string): CompactionProgram | undefined {
    const base = this.deps.baseProvider(provider) ?? provider;
    return COMPACTION_PROGRAMS.find((program) => program === base);
  }

  async resolve(
    field: CompactionField,
    agent: Pick<CompactedAgent, "provider" | "workspaceId" | "labels">,
  ): Promise<ResolvedCompaction> {
    const program = this.programOf(agent.provider);
    if (!program) return {};
    const workspaceMetadata = agent.workspaceId
      ? await this.workspaceMetadata(agent.workspaceId)
      : undefined;
    return resolveCompaction(field, { labels: agent.labels, workspaceMetadata, program });
  }

  /** A limit that cannot be set must not keep a prompt from its agent. */
  async prepareTurn(agent: CompactedAgent, busy: () => boolean): Promise<void> {
    const compaction = agent.session.compaction;
    if (!compaction) return;
    try {
      const { tokens } = await this.resolve("compactAt", agent);
      const wait = tokens !== compaction.limit && busy();
      const applied = !wait && (await compaction.setLimit(tokens));
      if (applied) this.waiting.delete(agent.id);
      else this.waiting.add(agent.id);
    } catch (error) {
      this.deps
        .logger()
        .warn({ err: error, agentId: agent.id }, "Could not set where a chat compacts");
    }
    if (agent.runtimeInfo) agent.runtimeInfo = this.describe(agent, agent.runtimeInfo);
  }

  describe<Info extends { extra?: Record<string, unknown> }>(
    agent: Pick<CompactedAgent, "id" | "session">,
    info: Info,
  ): Info {
    const compaction = agent.session.compaction;
    if (!compaction) return info;
    const { program, limit, own } = compaction;
    const status: CompactionStatus = {
      program,
      ...(limit === undefined ? {} : { limit }),
      ...(own === undefined ? {} : { own }),
      ...(this.waiting.has(agent.id) ? { waiting: true } : {}),
    };
    return { ...info, extra: { ...info.extra, compaction: status } };
  }

  /** The room a chat really has ends where it compacts, so that is what its usage is measured by. */
  measured(agent: Pick<CompactedAgent, "session">, event: AgentStreamEvent): AgentStreamEvent {
    if (event.type !== "usage_updated" && event.type !== "turn_completed") return event;
    const point = agent.session.compaction?.limit ?? agent.session.compaction?.own;
    const window = event.usage?.contextWindowMaxTokens;
    return point === undefined || window === undefined || window <= point
      ? event
      : { ...event, usage: { ...event.usage, contextWindowMaxTokens: point } };
  }

  /** A prompt reads what was unread. A compaction of Paseo's does not. */
  promptAccepted(agent: { id: string; attention: ManagedAgent["attention"] }): void {
    if (!this.isQuiet(agent.id)) agent.attention = { requiresAttention: false };
  }

  turnStarted(agent: { id: string }): void {
    this.endedQuiet.delete(agent.id);
  }

  startQuietly(agentId: string): void {
    this.quiet.add(agentId);
  }

  isQuiet(agentId: string): boolean {
    return this.quiet.has(agentId);
  }

  /** Claude repeats the prompt that starts a compaction. Nobody typed this one. */
  isOwnPrompt(agentId: string, item: AgentTimelineItem): boolean {
    return (
      item.type === "user_message" &&
      item.text.trim() === COMPACT_PROMPT &&
      !item.clientMessageId &&
      this.isQuiet(agentId)
    );
  }

  /** Somebody's prompt joined or replaced the compaction, or it never started. */
  endQuiet(agentId: string): void {
    this.quiet.delete(agentId);
  }

  /** The turn ended. Returns whether it was a quiet one to its end. */
  finishQuiet(agentId: string): boolean {
    const quiet = this.quiet.delete(agentId);
    if (quiet) this.endedQuiet.add(agentId);
    return quiet;
  }

  /** Whether an event belongs to a compaction that says nothing about the agent's own work. */
  isQuietTurn(agentId: string, event: AgentStreamEvent): boolean {
    if (event.type === "turn_started") return this.quiet.has(agentId);
    return (
      (event.type === "turn_completed" || event.type === "turn_canceled") &&
      this.endedQuiet.has(agentId)
    );
  }

  forget(agentId: string): void {
    this.endedQuiet.delete(agentId);
    this.quiet.delete(agentId);
    this.waiting.delete(agentId);
  }
}
