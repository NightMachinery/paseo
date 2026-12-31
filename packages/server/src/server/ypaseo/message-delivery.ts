// YPaseo fork: see YPASEO.md (message delivery, chat display, follow a reply). The choices kept with one agent, as
// the MCP tools take them.
import { z } from "zod";
import {
  AGENT_SEND_BEHAVIOR_LABEL,
  AGENT_SEND_BEHAVIORS,
  CHAT_DISPLAY_CHOICES,
  CHAT_DISPLAY_LABEL,
  FOLLOW_REPLY_CHOICES,
  FOLLOW_REPLY_LABEL,
  type FollowReply,
  INSTANT_DELIVERY_CHOICES,
} from "@getpaseo/protocol/agent-labels";
import {
  type CompactionChoice,
  COMPACTION_FIELDS,
  COMPACTION_PROGRAMS,
  compactionLabels,
  compactionProblem,
  type CompactionProgram,
} from "@getpaseo/protocol/ypaseo/compaction";
import {
  HEAR_LAST_PROBLEM,
  type HearLastChoice,
  hearLastLabels,
  MAX_HEAR_LAST,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { PaseoToolInputError } from "../agent/tools/types.js";

const compactionChoice = z.union([z.enum(["none", "default"]), z.number().int().positive()]);
const hearLastChoice = z.union([
  z.enum(["all", "default"]),
  z.number().min(0).max(MAX_HEAR_LAST, HEAR_LAST_PROBLEM),
]);
const HEAR =
  "Minutes of the user's newest recordings the model keeps as sound; older ones become their text, many at once, before Codex would drop them. The last message always stays whole. Codex only.";
const HARD = "Compact this chat at this many tokens at the latest, even in the middle of a reply.";
const SOFT =
  "Compact once a reply is over and the chat is past this many tokens (Claude and Codex).";

// YPaseo fork: see YPASEO.md (compaction limits).
export const agentCompactionFields = {
  compactAt: compactionChoice
    .optional()
    .describe(
      `${HARD} Claude and Codex agents; Claude takes 67000 or more. default follows the workspace's number, none leaves it to the program's own setting. A running chat takes a new number with its next prompt.`,
    ),
  compactAfterReply: compactionChoice
    .optional()
    .describe(`${SOFT} default follows the workspace's number, none turns it off.`),
  hearLast: hearLastChoice
    .optional()
    .describe(`${HEAR} default follows the workspace (7 minutes), all leaves it to Codex.`),
};
export const workspaceCompactionFields = {
  compactAt: compactionChoice
    .optional()
    .describe(
      `${HARD} For every Claude and Codex chat in the workspace without a number of its own. default removes the number, none leaves it to the program's own setting.`,
    ),
  compactAfterReply: compactionChoice
    .optional()
    .describe(`${SOFT} default removes the number, none turns it off.`),
  hearLast: hearLastChoice
    .optional()
    .describe(`${HEAR} default is 7 minutes, all leaves it to Codex.`),
  compactProgram: z
    .enum(COMPACTION_PROGRAMS)
    .optional()
    .describe("Give compactAt and compactAfterReply only to this program's chats here."),
};

export interface CompactionInput {
  compactAt?: CompactionChoice;
  compactAfterReply?: CompactionChoice;
  hearLast?: HearLastChoice;
}

export function namesCompaction(input: CompactionInput): boolean {
  return [input.compactAt, input.compactAfterReply, input.hearLast].some((v) => v !== undefined);
}

/** The choices by the names they are kept under. Refuses a number the program does not take. */
export function compactionChoices(input: CompactionInput, program?: CompactionProgram) {
  const choices = {
    ...(input.compactAt === undefined ? {} : { compactAt: input.compactAt }),
    ...(input.compactAfterReply === undefined ? {} : { afterReply: input.compactAfterReply }),
  };
  for (const field of COMPACTION_FIELDS) {
    const choice = choices[field];
    const problem = typeof choice === "number" && compactionProblem(field, choice, program);
    if (problem) throw new PaseoToolInputError(problem);
  }
  return choices;
}

/** The labels that give an agent its own numbers. */
export function agentCompactionLabels(
  input: CompactionInput,
  provider: string,
  program: CompactionProgram | undefined,
): Record<string, string> {
  const choices = compactionChoices(input, program);
  if (Object.keys(choices).length > 0 && !program)
    throw new PaseoToolInputError(
      `Compaction limits need a Claude or Codex agent; ${provider} takes none.`,
    );
  if (input.hearLast !== undefined && program !== "codex")
    throw new PaseoToolInputError(`hearLast needs a Codex agent; ${provider} takes none.`);
  return { ...compactionLabels(choices), ...hearLastLabels(input.hearLast) };
}

/** Labels to write, or what was asked for when no choice adds any. */
export function withChoiceLabels(
  labels: Record<string, string> | undefined,
  choices: Parameters<typeof choiceLabels>[0],
  compaction: Record<string, string>,
) {
  const added = { ...choiceLabels(choices), ...compaction };
  return Object.keys(added).length > 0 ? { ...labels, ...added } : labels;
}

export const deliveryFields = {
  agentSendBehavior: z
    .enum(AGENT_SEND_BEHAVIORS)
    .optional()
    .describe("Default behavior for messages this agent receives from other agents."),
  instantDelivery: z
    .enum(INSTANT_DELIVERY_CHOICES)
    .optional()
    .describe(
      "Codex only. Read all steers immediately, even during commands. May cut off an answer.",
    ),
  chatDisplay: z
    .enum(CHAT_DISPLAY_CHOICES)
    .optional()
    .describe(
      "How much of this agent's work its chat shows the user: everything (full), tool calls grouped (collapseToolCalls), or only the last message of each turn (collapseTurns). default follows the user's app setting.",
    ),
  followReply: z
    .enum(FOLLOW_REPLY_CHOICES)
    .optional()
    .describe(
      "How far this agent's chat scrolls along with a new reply: to its end (end, the default), or only until its first line is at the top (start), or below the last line of the user's own message (start-below-mine).",
    ),
};

interface LabelChoices {
  agentSendBehavior?: (typeof AGENT_SEND_BEHAVIORS)[number];
  chatDisplay?: (typeof CHAT_DISPLAY_CHOICES)[number];
  followReply?: FollowReply;
}

/** The choices that are kept as labels. */
export function choiceLabels({ agentSendBehavior, chatDisplay, followReply }: LabelChoices) {
  return {
    ...(agentSendBehavior ? { [AGENT_SEND_BEHAVIOR_LABEL]: agentSendBehavior } : {}),
    ...(chatDisplay ? { [CHAT_DISPLAY_LABEL]: chatDisplay } : {}),
    ...(followReply ? { [FOLLOW_REPLY_LABEL]: followReply } : {}),
  };
}

export function creationDelivery(
  provider: string,
  input: LabelChoices & {
    instantDelivery?: (typeof INSTANT_DELIVERY_CHOICES)[number];
    settings?: { features?: Record<string, unknown> };
  },
) {
  if (input.instantDelivery && provider !== "codex")
    throw new PaseoToolInputError("Instant delivery requires a Codex agent.");
  return {
    labels: choiceLabels(input),
    providerOptions:
      input.instantDelivery && input.instantDelivery !== "default"
        ? { ...input.settings?.features, instant_delivery: input.instantDelivery === "on" }
        : input.settings?.features,
  };
}
