import { describe, expect, it } from "vitest";
import {
  answerIn,
  answerLine,
  parseExercises,
  shuffledWords,
  toggleWord,
  usedWords,
} from "./exercise.js";

const CAREFUL =
  "Ich | muss | vorsichtig | sein.\n-\nI | must | careful | be\n= I need to be careful.";
const BOOTS =
  "Wie | viel | kosten | deine | Stiefel?\n-\nhow | much | cost | your | boots\n= How much are your boots?";

const prompts = (source: string) =>
  parseExercises(source, "de", "write").map(({ prompt, gloss }) => [
    gloss.speaker,
    prompt,
    gloss.sentence,
  ]);
const BOTH = [
  ["Anna", "I need to be careful.", "Ich muss vorsichtig sein."],
  ["Anna", "How much are your boots?", "Wie viel kosten deine Stiefel?"],
];

describe("a block with several sentences", () => {
  it.each([
    ["the name first", `@ Anna\n${CAREFUL}\n\n${BOOTS}`],
    ["the name last", `${CAREFUL}\n\n${BOOTS}\n@ Anna`],
    ["the name on its own at the end", `${CAREFUL}\n\n${BOOTS}\n\n@ Anna`],
    ["no empty line between them", `${CAREFUL}\n${BOOTS}\n@ Anna`],
    ["empty lines within them", `${CAREFUL.replaceAll("\n", "\n\n")}\n\n${BOOTS}\n@ Anna`],
    [
      "the translations first",
      `@ Anna\n= I need to be careful.\nIch | muss | vorsichtig | sein.\n= How much are your boots?\nWie | viel | kosten | deine | Stiefel?`,
    ],
  ])("reads %s", (_, source) => {
    expect(prompts(source)).toEqual(BOTH);
  });

  it("keeps two speakers, and tasks without an answer", () => {
    expect(prompts(`@ Anna\n${CAREFUL}\n\n@ Ben\n${BOOTS}`).map(([name]) => name)).toEqual([
      "Anna",
      "Ben",
    ]);
    expect(prompts("= You are late. Apologize.\n\n= Ask for the way.")).toEqual([
      ["", "You are late. Apologize.", ""],
      ["", "Ask for the way.", ""],
    ]);
  });
});

it("reads the boxes of a sentence with gaps, also at the end of a word", () => {
  const [exercise] = parseExercises(
    "Ich | gehe | mit | mein[em] | Hund | in | [den] | Park.\n= I walk my dog in the park.",
    "de",
    "blank",
  );
  expect(exercise).toMatchObject({
    prompt: "Ich gehe mit mein___ Hund in ___ Park.",
    gloss: { sentence: "Ich gehe mit meinem Hund in den Park." },
    blanks: [
      { word: 3, before: "mein", after: "" },
      { word: 6, before: "", after: "" },
    ],
  });
  expect(answerLine({ prompt: exercise!.prompt, answers: ["em", " "] })).toBe(
    "„Ich gehe mit mein___ Hund in ___ Park.“ → em, …",
  );
  expect(parseExercises("Ohne | Lücke.", "de", "blank")).toEqual([]);
});

it("keeps the pronunciation behind a box out of the question and the answers", () => {
  const source = "Ich | bin | [Petra] /ˈpeːtʁa/ | Berg[er] /ˈbɛʁɡɐ/.\nI | am | Petra | Berger";
  const [exercise] = parseExercises(source, "de", "blank");
  expect(exercise).toMatchObject({
    prompt: "Ich bin ___ Berg___.",
    gloss: { sentence: "Ich bin Petra Berger.", ipa: "ˈpeːtʁa ˈbɛʁɡɐ" },
    blanks: [
      { word: 2, before: "", after: "" },
      { word: 3, before: "Berg", after: "." },
    ],
  });
  expect(exercise!.gloss.words[2]!.written).toEqual({ word: "Petra /ˈpeːtʁa/", ipa: "" });
  const ordered = parseExercises(source.replace(/[[\]]/g, ""), "de", "order")[0]!;
  expect(shuffledWords(ordered.gloss).toSorted()).toEqual(["Berger", "Ich", "Petra", "bin"]);
});

it("shows the sentence that is to be said, and names the recording in the answer", () => {
  const [exercise] = parseExercises(CAREFUL, "de", "speak");
  expect(exercise!.prompt).toBe("Ich muss vorsichtig sein.");
  expect(answerLine({ prompt: exercise!.prompt, answers: [""] }, 2)).toBe(
    "„Ich muss vorsichtig sein.“ → (spoken, recording 2)",
  );
  expect(answerLine({ prompt: "I need to be careful.", answers: ["Ich muss"] }, 1)).toBe(
    "„I need to be careful.“ → Ich muss (spoken, recording 1)",
  );
  expect(parseExercises("= Only a translation.", "de", "speak")).toEqual([]);
});

it("finds an answer in the message that took it along", () => {
  const line = answerLine({
    prompt: "I need to be careful.",
    answers: ["Ich muss\nvorsichtig sein. "],
  });
  const message = `Hello.\n\n${line}\n\n---\nOpened: nothing`;
  expect(answerIn(message, "I need to be careful.")).toBe("Ich muss vorsichtig sein.");
  expect(answerIn(message, "I need to be")).toBeNull();
});

describe("words to put in order", () => {
  const { gloss } = parseExercises(BOOTS, "de", "order")[0]!;
  const words = shuffledWords(gloss);

  it("mixes them, in the same way each time and without the last one's punctuation", () => {
    expect(words.toSorted()).toEqual(["Stiefel", "Wie", "deine", "kosten", "viel"]);
    expect(words.join(" ")).not.toBe("Wie viel kosten deine Stiefel");
    expect(shuffledWords(gloss)).toEqual(words);
  });

  it("writes a word at the end and takes it out again, also when it was typed", () => {
    const [a, b] = [words.indexOf("Wie"), words.indexOf("viel")];
    const both = toggleWord(toggleWord("", words, a), words, b);
    expect(both).toBe("Wie viel");
    expect(toggleWord(both, words, a)).toBe("viel");
    expect(usedWords("wie viel?", words).map((place) => place !== null)).toEqual(
      words.map((word) => word === "Wie" || word === "viel"),
    );
  });

  it("tells a word that comes twice apart, and a box with two words", () => {
    const twice = ["die", "im Haus", "die"];
    expect(usedWords("die Katze im Haus", twice).map((place) => place !== null)).toEqual([
      true,
      true,
      false,
    ]);
    expect(toggleWord("die Katze im Haus", twice, 1)).toBe("die Katze");
  });
});
