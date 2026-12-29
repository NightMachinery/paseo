// YPaseo fork: see YPASEO.md. The composer's submit, with what the word cards add to a message: the
// words marked to be asked about, then the cards that were opened.
import {
  submitAgentInput as submitAsGiven,
  type AgentInputSubmitActionInput,
  type AgentInputSubmitResult,
} from "@/composer/submit";
import { takeOpenedReport } from "./opened-cards";
import { isWordQuestion, wordQuestionLine } from "./word-question";

/**
 * The message as sent: its marks become lines of text and leave the attachments. A rule sets them
 * apart from the reader's own text, after an empty line, since Markdown makes a heading of text
 * right above it. A message of such lines alone has none, so that it never starts with dashes.
 */
function withLines<T extends { message: string; attachments: unknown[] }>(
  sent: T,
  opened: string | null,
): T {
  const questions = sent.attachments.filter(isWordQuestion);
  const lines = questions.map(wordQuestionLine);
  if (opened) lines.push(opened);
  if (lines.length === 0) return sent;
  return {
    ...sent,
    message: [sent.message, lines.join("\n")].filter(Boolean).join("\n\n---\n"),
    attachments: sent.attachments.filter((attachment) => !isWordQuestion(attachment)),
  };
}

/**
 * A submission that goes out with the lines of the cards. The submission itself keeps the marks, so
 * a failed send puts them back and not their lines.
 */
export function withCardLines<T>(
  input: AgentInputSubmitActionInput<T>,
  opened: string | null,
): AgentInputSubmitActionInput<T> {
  const { outbox } = input;
  return {
    ...input,
    queueMessage: (message) => input.queueMessage(withLines(message, opened)),
    submitMessage: (message) => input.submitMessage(withLines(message, opened)),
    ...(outbox
      ? { outbox: { record: (message) => outbox.record(withLines(message, opened)) } }
      : {}),
  };
}

/** `chat` is null before the agent exists. */
export async function submitAgentInput<T>({
  chat,
  ...input
}: AgentInputSubmitActionInput<T> & {
  chat: { serverId: string; agentId: string } | null;
}): Promise<AgentInputSubmitResult> {
  const report = chat && takeOpenedReport(chat, input.message);
  let result: AgentInputSubmitResult = "failed";
  try {
    result = await submitAsGiven(withCardLines(input, report?.line ?? null));
    return result;
  } finally {
    if (result === "failed" || result === "noop") report?.takeBack();
  }
}
