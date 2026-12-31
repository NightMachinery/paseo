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
import {
  HEAR_LAST_LABEL,
  HEAR_LAST_PROBLEM,
  type HearLastChoice,
  hearLastLabels,
  parseMinutes,
  readHearLast,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import type { CommandError } from "../output/index.js";

export interface CompactionOptions {
  compactAt?: CompactionChoice;
  compactAfterReply?: CompactionChoice;
  hearLast?: HearLastChoice;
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

function parseHearLastChoice(text: string): HearLastChoice {
  if (text === "all" || text === "default") return text;
  const minutes = parseMinutes(text);
  if (minutes === null) throw new InvalidArgumentError(`${HEAR_LAST_PROBLEM} Or all, or default.`);
  return minutes;
}

export function hearLastOption() {
  return new Option(
    "--hear-last <minutes>",
    "Keep this many minutes of a Codex chat's newest recordings as sound; older ones become their text (all: leave it to Codex; default: the next wider level, 7)",
  ).argParser(parseHearLastChoice);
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
    | {
        features?: {
          compactionLimits?: { programs: Record<string, string>; hearLast?: boolean } | undefined;
        } | null;
      }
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

/** Refuses a host that would store the choice unread. */
export function requireHearLast(client: Host): void {
  if (!client.getLastServerInfoMessage()?.features?.compactionLimits?.hearLast)
    refuse("Update the host to choose how much of a chat's recordings stays sound.");
}

/** The labels that give one agent its own numbers; empty when none are asked for. */
export function agentCompactionLabels(
  options: CompactionOptions,
  provider: string,
  client: Host,
): Record<string, string> {
  const { compactAt, compactAfterReply, hearLast } = options;
  if ([compactAt, compactAfterReply, hearLast].every((choice) => choice === undefined)) return {};
  const name = hostCompactionPrograms(client)[provider];
  const program = COMPACTION_PROGRAMS.find((known) => known === name);
  if (!program) refuse(`Compaction limits need a Claude or Codex agent; ${provider} takes none.`);
  if (hearLast !== undefined) {
    requireHearLast(client);
    if (program !== "codex") refuse(`--hear-last needs a Codex agent; ${provider} takes none.`);
  }
  return { ...compactionLabels(compactionChoices(options, program)), ...hearLastLabels(hearLast) };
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
    HearLast: readHearLast(agent.labels[HEAR_LAST_LABEL]) ?? "default",
  };
}
