import { expect, it } from "vitest";
import type { WordQuestion } from "./word-question-schema";
import { wordQuestionLine } from "./word-question";

const word: WordQuestion = {
  kind: "word_question",
  text: "heute",
  sentence: "Der Zug fährt heute nicht.",
};
const link: WordQuestion = { kind: "word_question", text: "der Bahnhof", sentence: null };

// docs/ypaseo-speech.md promises this wording to the agents that read it.
it("asks about a word in its sentence, and about a link's text alone", () => {
  expect(wordQuestionLine(word)).toBe("Please explain „heute“ in „Der Zug fährt heute nicht.“");
  expect(wordQuestionLine(link)).toBe("Please explain „der Bahnhof“");
  expect(wordQuestionLine({ ...word, text: "Danke!", sentence: "Danke!" })).toBe(
    "Please explain „Danke!“",
  );
  const grammar: WordQuestion = {
    kind: "word_question",
    text: "Der Schlüssel liegt unter der alten Treppe im Hof.",
    sentence: null,
    grammar: true,
  };
  expect(wordQuestionLine(grammar)).toBe(
    "Please explain the grammar of „Der Schlüssel liegt unter der alten Treppe im Hof.“",
  );
});
