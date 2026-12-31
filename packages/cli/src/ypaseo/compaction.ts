// YPaseo fork: see YPASEO.md (compaction limits).
import { InvalidArgumentError, Option } from "commander";
import { z } from "zod";
import {
  agentCompaction,
  type CompactionChoice,
  type CompactionNumber,
  COMPACTION_FIELDS,
  COMPACTION_PROGRAMS,
  compactionLabels,
  compactionProblem,
  type CompactionProgram,
  formatTokens,
  parseTokens,
} from "@getpaseo/protocol/ypaseo/compaction";
import type { CommandError } from "../output/index.js";

export interface CompactionOptions {
  compactAt?: CompactionChoice;
  compactAfterReply?: CompactionChoice;
}

export function parseCompactionChoice(text: string): CompactionChoice {
  if (text === "none" || text === "default") return text;
  if (text === "off") return "none";
  const tokens = parseTokens(text);
  if (tokens === null)
    throw new InvalidArgumentError("Use tokens such as 250k or 250000, or none, or default.");
  return tokens;
}

export function compactAtOption() {
  return new Option(
    "--compact-at <tokens>",
    "Compact a Claude or Codex chat at this many tokens at the latest (250k; none: the program's own limit; default: the next wider level)",
  ).argParser(parseCompactionChoice);
}

export function compactAfterReplyOption() {
  return new Option(
    "--compact-after-reply <tokens>",
    "Compact once a reply is over and the chat is past this many tokens (none: never; default: the next wider level)",
  ).argParser(parseCompactionChoice);
}

function refuse(message: string): never {
  throw { code: "INVALID_COMPACTION_LIMIT", message } satisfies CommandError;
}

export function compactionChoices(options: CompactionOptions, program?: CompactionProgram) {
  const choices = {
    ...(options.compactAt === undefined ? {} : { compactAt: options.compactAt }),
    ...(options.compactAfterReply === undefined ? {} : { afterReply: options.compactAfterReply }),
  };
  for (const field of COMPACTION_FIELDS) {
    const choice = choices[field];
    const problem = typeof choice === "number" ? compactionProblem(field, choice, program) : null;
    if (problem) refuse(problem);
  }
  return choices;
}

interface Host {
  getLastServerInfoMessage():
    | { features?: { compactionLimits?: { programs: Record<string, string> } | undefined } | null }
    | null
    | undefined;
}

/** The programs of the host's providers. Refuses a host that would store the numbers unread. */
export function hostCompactionPrograms(client: Host): Record<string, string> {
  return (
    client.getLastServerInfoMessage()?.features?.compactionLimits?.programs ??
    refuse("Update the host to set compaction limits.")
  );
}

/** The labels that give one agent its own numbers; empty when none are asked for. */
export function agentCompactionLabels(
  options: CompactionOptions,
  provider: string,
  client: Host,
): Record<string, string> {
  if (options.compactAt === undefined && options.compactAfterReply === undefined) return {};
  const name = hostCompactionPrograms(client)[provider];
  const program = COMPACTION_PROGRAMS.find((known) => known === name);
  if (!program) refuse(`Compaction limits need a Claude or Codex agent; ${provider} takes none.`);
  return compactionLabels(compactionChoices(options, program));
}

/** What `paseo inspect` says: the agent's own numbers, and where its chat compacts now. */
export function compactionFacts(agent: {
  labels: Record<string, string>;
  runtimeInfo?: { extra?: Record<string, unknown> };
}) {
  const own = agentCompaction(agent.labels);
  const show = (value: CompactionNumber | undefined) =>
    typeof value === "number" ? formatTokens(value) : (value ?? "default");
  const status = agent.runtimeInfo?.extra?.compaction;
  const now = z
    .object({ limit: z.number().optional(), own: z.number().optional() })
    .safeParse(status).data;
  return {
    CompactAt: show(own.compactAt),
    CompactAfterReply: show(own.afterReply),
    CompactsNowAt: now?.limit ?? now?.own ?? null,
  };
}
