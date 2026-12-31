// YPaseo fork: see YPASEO.md (compaction limits). What the sheets say about a chat's numbers.
import {
  COMPACTION_PROGRAM_NAMES,
  COMPACTION_PROGRAMS,
  type CompactionField,
  type CompactionNumbers,
  type CompactionProgram,
  type CompactionSource,
  formatTokens,
  parseTokens,
  resolveCompaction,
} from "@getpaseo/protocol/ypaseo/compaction";

type Bag = Record<string, unknown> | null | undefined;

export function compactionProgram(
  programs: Record<string, string> | undefined,
  provider: string | null | undefined,
): CompactionProgram | undefined {
  const name = provider ? programs?.[provider] : undefined;
  return COMPACTION_PROGRAMS.find((program) => program === name);
}

/** What the host says about the running chat (packages/server/src/ypaseo/compaction/agents.ts). */
export interface ChatCompaction {
  limit?: number;
  own?: number;
  waiting: boolean;
}

export function chatCompaction(extra: Bag): ChatCompaction | null {
  const value = extra?.compaction;
  if (typeof value !== "object" || value === null) return null;
  const { limit, own, waiting } = value as Record<string, unknown>;
  return {
    ...(typeof limit === "number" ? { limit } : {}),
    ...(typeof own === "number" ? { own } : {}),
    waiting: waiting === true,
  };
}

export const FIELD_TITLES: Record<CompactionField, string> = {
  compactAt: "Compact at",
  afterReply: "After a reply, compact above",
};
export const FIELD_NOTES: Record<CompactionField, string> = {
  compactAt: "The chat compacts when it reaches this many tokens, even in the middle of a turn.",
  afterReply:
    "Optional. A minute after a reply ends, a chat above this many tokens compacts, unless " +
    "messages are queued or background work runs.",
};

const SOURCES: Record<CompactionSource, string> = {
  agent: "set for this agent",
  workspace: "from the workspace",
  "workspace-program": "from the workspace",
};

/** The number that counts for a chat and where it comes from. */
export function compactAtSummary(input: {
  labels: Bag;
  workspaceMetadata: Bag;
  program: CompactionProgram;
  chat: ChatCompaction | null;
}): string {
  const { program, chat } = input;
  const { tokens, source } = resolveCompaction("compactAt", input);
  if (tokens !== undefined && source)
    return `Compacts at ${formatTokens(tokens)}, ${SOURCES[source]}.`;
  const name = COMPACTION_PROGRAM_NAMES[program];
  return chat?.own === undefined
    ? `${name}'s own settings decide when it compacts.`
    : `Compacts at ${formatTokens(chat.own)}, from ${name}'s own settings.`;
}

/** Whether the running chat already has the number that counts for it; "" when it does. */
export function compactAtNotice(input: {
  labels: Bag;
  workspaceMetadata: Bag;
  program: CompactionProgram;
  chat: ChatCompaction | null;
}): string {
  if (!input.chat) return "";
  if (resolveCompaction("compactAt", input).tokens === input.chat.limit) return "";
  return input.chat.waiting
    ? "Applies with a message sent after its background work has finished."
    : "Applies with its next message.";
}

/** What following the workspace means for an agent. */
export function workspaceHelp(
  field: CompactionField,
  workspaceMetadata: Bag,
  program: CompactionProgram,
): string {
  const { tokens } = resolveCompaction(field, { labels: null, workspaceMetadata, program });
  if (tokens !== undefined) return `${formatTokens(tokens)} there.`;
  return field === "compactAt"
    ? `No limit there: ${COMPACTION_PROGRAM_NAMES[program]}'s own settings decide.`
    : "Off there.";
}

/** What a program in a workspace gets when it has no number of its own. */
export function allProgramsHelp(field: CompactionField, numbers: CompactionNumbers): string {
  const value = numbers[field];
  if (typeof value === "number") return `${formatTokens(value)}.`;
  return field === "compactAt" ? "No limit: its own settings decide." : "Off.";
}

/** The number as text that gives the same number when it is read again. */
export function tokensText(tokens: number): string {
  const short = formatTokens(tokens);
  return parseTokens(short) === tokens ? short : String(tokens);
}
