// YPaseo fork: see YPASEO.md (compaction limits). A saved profile's numbers, as its form has them.
import type { AgentProfile } from "@getpaseo/protocol/messages";
import {
  type CompactionField,
  type CompactionNumber,
  compactionProblem,
  formatTokens,
  parseTokens,
} from "@getpaseo/protocol/ypaseo/compaction";
import { tokensText } from "./view";

/** What a profile's text field means: nothing when it is empty, "none" for "off". */
export function profileNumber(
  field: CompactionField,
  text: string,
): { value?: CompactionNumber; problem?: string } {
  const typed = text.trim().toLowerCase();
  if (!typed) return {};
  if (typed === "off" || typed === "none") return { value: "none" };
  const tokens = parseTokens(typed);
  if (tokens === null) return { problem: "Write a number of tokens, such as 250k, or off." };
  const problem = compactionProblem(field, tokens);
  return problem ? { problem } : { value: tokens };
}

export function profileNumberText(value: CompactionNumber | undefined): string {
  if (value === undefined) return "";
  return value === "none" ? "off" : tokensText(value);
}

/** The numbers a profile sets, for its row in the list. */
export function profileCompactionTags(
  profile: Pick<AgentProfile, "compactAt" | "compactAfterReply">,
): { id: string; label: string }[] {
  const { compactAt, compactAfterReply } = profile;
  return [
    ...(typeof compactAt === "number"
      ? [{ id: "compactAt", label: `Compacts at ${formatTokens(compactAt)}` }]
      : []),
    ...(typeof compactAfterReply === "number"
      ? [
          {
            id: "compactAfterReply",
            label: `Compacts after a reply above ${formatTokens(compactAfterReply)}`,
          },
        ]
      : []),
  ];
}
