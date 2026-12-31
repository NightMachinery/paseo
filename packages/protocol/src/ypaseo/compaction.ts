// YPaseo fork: see YPASEO.md (compaction limits). When a chat compacts: which numbers count, where
// they are kept, and which one wins. An agent keeps its own as labels (a saved profile's numbers
// become the agent's own when it starts), a workspace keeps its as metadata.
import { z } from "zod";
import type { JsonValue } from "../agent-types.js";

export const COMPACT_AT_LABEL = "ypaseo.compact-at";
export const COMPACT_AFTER_REPLY_LABEL = "ypaseo.compact-after-reply";
export const WORKSPACE_COMPACTION_KEY = "ypaseo.compaction";

export const COMPACTION_PROGRAMS = ["claude", "codex"] as const;
export type CompactionProgram = (typeof COMPACTION_PROGRAMS)[number];
export const COMPACTION_PROGRAM_NAMES: Record<CompactionProgram, string> = {
  claude: "Claude",
  codex: "Codex",
};

/** Tokens, or "none": no number of Paseo's here, whatever a wider level says. */
export type CompactionNumber = number | "none";
export const COMPACTION_FIELDS = ["compactAt", "afterReply"] as const;
export type CompactionField = (typeof COMPACTION_FIELDS)[number];
export type CompactionNumbers = { [K in CompactionField]?: CompactionNumber };
export type WorkspaceCompaction = CompactionNumbers & {
  programs?: Partial<Record<CompactionProgram, CompactionNumbers>>;
};

/** Claude Code compacts this many tokens before the window it is given, which is at least 100,000. */
export const CLAUDE_COMPACTION_RESERVE = 33_000;
export const MIN_COMPACTION_TOKENS = 30_000;
export const MAX_COMPACTION_TOKENS = 10_000_000;

export function minimumCompaction(field: CompactionField, program?: CompactionProgram): number {
  return field === "compactAt" && program === "claude"
    ? 100_000 - CLAUDE_COMPACTION_RESERVE
    : MIN_COMPACTION_TOKENS;
}

const NumberSchema = z.union([
  z.literal("none"),
  z.number().int().min(MIN_COMPACTION_TOKENS).max(MAX_COMPACTION_TOKENS),
]);

function readNumber(value: unknown): CompactionNumber | undefined {
  const parsed = NumberSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function readNumbers(value: unknown): CompactionNumbers {
  const record = z.record(z.string(), z.unknown()).safeParse(value);
  if (!record.success) return {};
  const compactAt = readNumber(record.data.compactAt);
  const afterReply = readNumber(record.data.afterReply);
  return {
    ...(compactAt === undefined ? {} : { compactAt }),
    ...(afterReply === undefined ? {} : { afterReply }),
  };
}

export function agentCompaction(
  labels: Record<string, unknown> | null | undefined,
): CompactionNumbers {
  const read = (value: unknown) =>
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return readNumbers({
    compactAt: read(labels?.[COMPACT_AT_LABEL]),
    afterReply: read(labels?.[COMPACT_AFTER_REPLY_LABEL]),
  });
}

/** What a person or an agent asks for: a number, "none", or "default" to leave it to the workspace. */
export type CompactionChoice = CompactionNumber | "default";

export function compactionLabels(choices: {
  [K in CompactionField]?: CompactionChoice;
}): Record<string, string> {
  return {
    ...(choices.compactAt === undefined ? {} : { [COMPACT_AT_LABEL]: String(choices.compactAt) }),
    ...(choices.afterReply === undefined
      ? {}
      : { [COMPACT_AFTER_REPLY_LABEL]: String(choices.afterReply) }),
  };
}

export function workspaceCompaction(
  metadata: Record<string, unknown> | null | undefined,
): WorkspaceCompaction {
  const value = metadata?.[WORKSPACE_COMPACTION_KEY];
  const programs = z.object({ programs: z.record(z.string(), z.unknown()) }).safeParse(value)
    .data?.programs;
  const perProgram: WorkspaceCompaction["programs"] = {};
  for (const program of COMPACTION_PROGRAMS) {
    const numbers = readNumbers(programs?.[program]);
    if (Object.keys(numbers).length > 0) perProgram[program] = numbers;
  }
  return {
    ...readNumbers(value),
    ...(Object.keys(perProgram).length > 0 ? { programs: perProgram } : {}),
  };
}

function patchNumbers(
  current: CompactionNumbers,
  choices: { [K in CompactionField]?: CompactionChoice },
): CompactionNumbers {
  const next = { ...current };
  for (const field of COMPACTION_FIELDS) {
    const choice = choices[field];
    if (choice === "default") delete next[field];
    else if (choice !== undefined) next[field] = choice;
  }
  return next;
}

/** The metadata patch that makes this change to a workspace, for all programs or for one. */
export function workspaceCompactionPatch(
  metadata: Record<string, unknown> | null | undefined,
  choices: { [K in CompactionField]?: CompactionChoice },
  program?: CompactionProgram,
): Record<string, JsonValue> {
  const { programs = {}, ...own } = workspaceCompaction(metadata);
  const nextOwn = program ? own : patchNumbers(own, choices);
  const nextPrograms = { ...programs };
  if (program) {
    const numbers = patchNumbers(programs[program] ?? {}, choices);
    if (Object.keys(numbers).length > 0) nextPrograms[program] = numbers;
    else delete nextPrograms[program];
  }
  const next = {
    ...nextOwn,
    ...(Object.keys(nextPrograms).length > 0 ? { programs: nextPrograms } : {}),
  };
  // Rebuilt for its type: an absent field and a missing one are the same in JSON.
  const value: JsonValue = Object.keys(next).length > 0 ? JSON.parse(JSON.stringify(next)) : null;
  return { [WORKSPACE_COMPACTION_KEY]: value };
}

export type CompactionSource = "agent" | "workspace-program" | "workspace";
export interface ResolvedCompaction {
  /** Absent: the program's own setting counts for `compactAt`, and nothing for `afterReply`. */
  tokens?: number;
  /** Absent when no level says anything. */
  source?: CompactionSource;
}

/** The closest level that says something wins: the agent, its program here, then the workspace. */
export function resolveCompaction(
  field: CompactionField,
  input: {
    labels: Record<string, unknown> | null | undefined;
    workspaceMetadata: Record<string, unknown> | null | undefined;
    program: CompactionProgram;
  },
): ResolvedCompaction {
  const workspace = workspaceCompaction(input.workspaceMetadata);
  const levels: [CompactionSource, CompactionNumber | undefined][] = [
    ["agent", agentCompaction(input.labels)[field]],
    ["workspace-program", workspace.programs?.[input.program]?.[field]],
    ["workspace", workspace[field]],
  ];
  const found = levels.find(([, value]) => value !== undefined);
  if (!found) return {};
  const [source, value] = found;
  if (typeof value !== "number") return { source };
  // One number for a whole workspace can be below what one of its programs takes.
  return { source, tokens: Math.max(value, minimumCompaction(field, input.program)) };
}

/** "250k", "1.2m" or "250000"; null when it is none of these. */
export function parseTokens(text: string): number | null {
  const match = /^(\d+(?:[.,]\d+)?)\s*([km])?$/i.exec(
    text.trim().replace(/(\d)[ _,](?=\d{3}\b)/g, "$1"),
  );
  if (!match) return null;
  const unit = { k: 1000, m: 1_000_000 }[match[2]?.toLowerCase() ?? ""] ?? 1;
  return Math.round(Number(match[1].replace(",", ".")) * unit);
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(2))}m`;
  return tokens >= 1000 ? `${Number((tokens / 1000).toFixed(1))}k` : String(tokens);
}

/** Why a number cannot be used, or null. */
export function compactionProblem(
  field: CompactionField,
  tokens: number,
  program?: CompactionProgram,
): string | null {
  const minimum = minimumCompaction(field, program);
  if (tokens < minimum) {
    const who = program && minimum > MIN_COMPACTION_TOKENS ? COMPACTION_PROGRAM_NAMES[program] : "";
    return who
      ? `${who} cannot compact below ${formatTokens(minimum)} tokens.`
      : `Use at least ${formatTokens(minimum)} tokens.`;
  }
  return tokens > MAX_COMPACTION_TOKENS
    ? `Use at most ${formatTokens(MAX_COMPACTION_TOKENS)} tokens.`
    : null;
}
