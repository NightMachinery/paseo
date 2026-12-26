import { expect, it, vi } from "vitest";
import type { WordQuestion } from "./word-question-schema";
import { withWordQuestionsAsText, wordQuestionLine } from "./word-question";

const word: WordQuestion = {
  kind: "word_question",
  text: "heute",
  sentence: "Der Zug fährt heute nicht.",
};
const link: WordQuestion = { kind: "word_question", text: "der Bahnhof", sentence: null };
const image = { kind: "image", metadata: { id: "i" } };

// docs/ypaseo-speech.md promises this wording to the agents that read it.
it("asks about a word in its sentence, and about a link's text alone", () => {
  expect(wordQuestionLine(word)).toBe("Please explain „heute“ in „Der Zug fährt heute nicht.“");
  expect(wordQuestionLine(link)).toBe("Please explain „der Bahnhof“");
  expect(wordQuestionLine({ ...word, text: "Danke!", sentence: "Danke!" })).toBe(
    "Please explain „Danke!“",
  );
});

it("sends the marks as lines after the message, by every way out, and keeps the draft's own", () => {
  type Submission = Parameters<typeof withWordQuestionsAsText>[0];
  const [submitMessage, queueMessage, record] = [vi.fn(), vi.fn(), vi.fn()];
  const attachments = [word, image, link];
  const input = {
    message: "Next.",
    attachments,
    submitMessage,
    queueMessage,
    outbox: { record },
  } as unknown as Submission;
  const wrapped = withWordQuestionsAsText(input);
  const sent = { message: "Next.", attachments } as never;
  void wrapped.submitMessage(sent);
  wrapped.queueMessage(sent);
  void wrapped.outbox!.record(sent);
  const expected = {
    message: `Next.\n\n${wordQuestionLine(word)}\n${wordQuestionLine(link)}`,
    attachments: [image],
  };
  for (const out of [submitMessage, queueMessage, record])
    expect(out).toHaveBeenCalledWith(expected);
  expect(wrapped).toMatchObject({ message: "Next.", attachments });
});

it("sends marks without a message of their own", () => {
  const submitMessage = vi.fn();
  const wrapped = withWordQuestionsAsText({ submitMessage } as never);
  void wrapped.submitMessage({ message: "", attachments: [link] } as never);
  expect(submitMessage).toHaveBeenCalledWith({ message: wordQuestionLine(link), attachments: [] });
});
