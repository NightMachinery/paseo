// YPaseo fork: see YPASEO.md. The composer's submit, with what the word cards add to a message: the
// answers to exercises, the words marked to be asked about, the cards that were opened, then the
// words without a pronunciation.
import { UploadedFileAttachmentSchema } from "@getpaseo/protocol/messages";
import {
  submitAgentInput as submitAsGiven,
  type AgentInputSubmitActionInput,
  type AgentInputSubmitResult,
} from "@/composer/submit";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { answerLine } from "@getpaseo/protocol/ypaseo/gloss/exercise";
import { isCommand, takeOpenedReport, type OpenedReport } from "./opened-cards";
import { wordQuestionLine } from "./word-question";
import { isCardMark, isExerciseAnswer, isWordQuestion } from "./word-question-schema";

const audioFiles = (attachments: readonly unknown[]) =>
  attachments.filter(
    (other) =>
      typeof other === "object" &&
      other !== null &&
      "attachment" in other &&
      UploadedFileAttachmentSchema.safeParse(other.attachment).data?.role === "audio",
  ).length;

type CardLines = Pick<OpenedReport, "lines" | "answers">;
const NO_CARDS: CardLines = { lines: [], answers: [] };

/**
 * The message as sent: its marks become lines of text and leave the attachments. The answers are the
 * reader's own words and follow theirs. A rule sets the other lines apart, after an empty line,
 * since Markdown makes a heading of text right above it. A message of such lines alone has none, so
 * that it never starts with dashes. What the reader said goes along as files, in the order of the
 * lines that name them.
 */
function withLines<T extends { message: string; attachments: unknown[] }>(
  sent: T,
  { lines: told, answers }: CardLines,
): T {
  const lines = [...sent.attachments.filter(isWordQuestion).map(wordQuestionLine), ...told];
  if (lines.length === 0 && answers.length === 0) return sent;
  const attachments = sent.attachments.filter((attachment) => !isCardMark(attachment));
  let recordings = audioFiles(attachments);
  const answered = answers.map((answer) => {
    if (!answer.recording) return answerLine(answer);
    attachments.push({ kind: "file", attachment: answer.recording.file });
    return answerLine(answer, ++recordings);
  });
  const own = [sent.message, answered.join("\n")].filter(Boolean).join("\n\n");
  return {
    ...sent,
    message: [own, lines.join("\n")].filter(Boolean).join("\n\n---\n"),
    attachments,
  };
}

/**
 * A submission that goes out with the lines of the cards. The submission itself keeps the marks, so
 * a failed send puts them back and not their lines.
 */
export function withCardLines<T>(
  input: AgentInputSubmitActionInput<T>,
  cards: CardLines,
): AgentInputSubmitActionInput<T> {
  const { outbox } = input;
  return {
    ...input,
    queueMessage: (message) => input.queueMessage(withLines(message, cards)),
    submitMessage: (message) => input.submitMessage(withLines(message, cards)),
    ...(outbox
      ? { outbox: { record: (message) => outbox.record(withLines(message, cards)) } }
      : {}),
  };
}

interface Chat {
  serverId: string;
  agentId: string;
}

/** A command has no room for lines, so its chat's draft keeps the marks for the next message. */
async function submitCommand<T>(
  chat: Chat,
  input: AgentInputSubmitActionInput<T>,
): Promise<AgentInputSubmitResult> {
  const attachments: readonly unknown[] = input.attachments;
  const kept = attachments.filter(isCardMark);
  const result = await submitAsGiven({
    ...input,
    attachments: input.attachments.filter((attachment) => !isCardMark(attachment)),
  });
  if (kept.length > 0 && result !== "noop") {
    useDraftStore.getState().updateDraftInput({
      draftKey: buildDraftStoreKey(chat),
      update: (draft) => ({ ...draft, attachments: [...draft.attachments, ...kept] }),
    });
  }
  return result;
}

/** `chat` is null before the agent exists. */
export async function submitAgentInput<T>({
  chat,
  ...input
}: AgentInputSubmitActionInput<T> & { chat: Chat | null }): Promise<AgentInputSubmitResult> {
  if (chat && isCommand(input.message)) return submitCommand(chat, input);
  const attachments: readonly unknown[] = input.attachments;
  const report = chat && takeOpenedReport(chat, attachments.filter(isExerciseAnswer));
  let result: AgentInputSubmitResult = "failed";
  try {
    result = await submitAsGiven(withCardLines(input, report ?? NO_CARDS));
    return result;
  } finally {
    if (result === "failed" || result === "noop") report?.takeBack();
  }
}
