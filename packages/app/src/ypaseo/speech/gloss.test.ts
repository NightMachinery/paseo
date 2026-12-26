import { describe, expect, it } from "vitest";
import { splitMermaidFences } from "@/components/markdown/fence/mermaid/segments";
import { stabilizeStreamingMarkdown } from "@/components/markdown/streaming";
import { parseGloss, parseGlossFence, unbrokenIpa, withIpa, withoutIpaJoiners } from "./gloss";

describe("parseGlossFence", () => {
  it.each([
    ["gloss-de", { language: "de", hides: "nothing" }],
    ["gloss-de-DE", { language: "de-DE", hides: "nothing" }],
    ["gloss-de-hidden", { language: "de", hides: "text" }],
    ["gloss-pt-BR-quiz", { language: "pt-BR", hides: "meaning" }],
    ["gloss", null],
    ["gloss-", null],
    ["glossary", null],
    ["", null],
  ])("reads %s", (fence, expected) => {
    expect(parseGlossFence(fence)).toEqual(expected);
  });
});

describe("unbrokenIpa", () => {
  it("holds a word together at its stress marks, and still lets a line end between words", () => {
    const shown = unbrokenIpa("ˈhɔʏtə tsuˈzamən ˈʊntɐˌveːks");
    expect(shown).toBe("ˈhɔʏtə tsu\u2060ˈzamən ˈʊntɐ\u2060ˌveːks");
    expect(withoutIpaJoiners(shown)).toBe("ˈhɔʏtə tsuˈzamən ˈʊntɐˌveːks");
  });
});

describe("parseGloss", () => {
  it("reads words, IPA, meanings and the translation", () => {
    const gloss = parseGloss(
      "Guten | Morgen!\nˈɡuːtn̩ | ˈmɔʁɡn̩\ngood | morning\n= Good morning!\n",
      "de",
    );
    expect(gloss).toEqual({
      speaker: "",
      sentence: "Guten Morgen!",
      ipa: "ˈɡuːtn̩ ˈmɔʁɡn̩",
      translation: "Good morning!",
      words: [
        { word: "Guten", ipa: "ˈɡuːtn̩", meaning: "good" },
        { word: "Morgen!", ipa: "ˈmɔʁɡn̩", meaning: "morning" },
      ],
    });
  });

  it("keeps every cell when the rows have different lengths", () => {
    expect(parseGloss("Hola | amigo\nˈola\nhello | friend | extra", "es").words).toEqual([
      { word: "Hola", ipa: "ˈola", meaning: "hello" },
      { word: "amigo", ipa: "", meaning: "friend" },
      { word: "", ipa: "", meaning: "extra" },
    ]);
  });

  it("reads a dash as nothing, for a cell and for a row", () => {
    const gloss = parseGloss("| Hola | , | Ana |\n-\nhello | - | Ana", "es");
    expect(gloss.ipa).toBe("");
    expect(gloss.words[1]).toEqual({ word: ",", ipa: "", meaning: "" });
  });

  it("joins words without spaces where the language has none", () => {
    expect(parseGloss("水 | を | 飲む", "ja-JP").sentence).toBe("水を飲む");
  });

  it("reads who says it, wherever the line stands", () => {
    const rows = "Guten | Morgen!\nˈɡuːtn̩ | ˈmɔʁɡn̩\ngood | morning\n= Good morning!";
    const plain = parseGloss(rows, "de");
    expect(parseGloss(`@ Anna Berg\n${rows}`, "de")).toEqual({ ...plain, speaker: "Anna Berg" });
    expect(parseGloss(rows.replace("\n=", "\n@Anna\n="), "de")).toEqual({
      ...plain,
      speaker: "Anna",
    });
  });

  it("passes over lines a newer agent may write, but not a sentence that looks like one", () => {
    const rows = "Guten | Morgen!\n-\ngood | morning";
    expect(parseGloss(`# later\n% later\n${rows}\n~ later`, "de")).toEqual(parseGloss(rows, "de"));
    expect(parseGloss("#1 | ist | hier", "de").sentence).toBe("#1 ist hier");
  });

  it("reads a block that has only begun to arrive", () => {
    expect(parseGloss("", "de").words).toEqual([]);
    expect(parseGloss("Guten | Mor", "de").sentence).toBe("Guten Mor");
  });
});

it("takes a gloss out of the native text view with its fence", () => {
  const source = "Before\n\n```gloss-de-hidden\nHallo\n```\n\nAfter";
  expect(splitMermaidFences(source)).toEqual([
    { kind: "markdown", id: "0", source: "Before\n\n" },
    { kind: "gloss", id: "1", source: "Hallo", fence: "gloss-de-hidden" },
    { kind: "markdown", id: "2", source: "\n\nAfter" },
  ]);
});

it("never shows a hidden gloss as an open one while its fence line arrives", () => {
  const source = "Listen:\n\n```gloss-de-hidden\nHallo";
  for (let end = 1; end < source.length; end++) {
    const shown = stabilizeStreamingMarkdown(source.slice(0, end));
    const fence = /```(\S*)/.exec(shown)?.[1];
    if (fence !== undefined) expect(fence).toBe("gloss-de-hidden");
  }
});

it("takes other pronunciations into the words and the sentence, and keeps its own for empty ones", () => {
  const gloss = parseGloss("Der | Schlüssel | da\nder | ˈʃlʏsəl | -", "de");
  const checked = withIpa(gloss, ["deːɐ̯", "", ""]);
  expect(checked.ipa).toBe("deːɐ̯ ˈʃlʏsəl");
  expect(checked.words.map(({ ipa }) => ipa)).toEqual(["deːɐ̯", "ˈʃlʏsəl", ""]);
  expect(checked.words[0]!.word).toBe("Der");
});
