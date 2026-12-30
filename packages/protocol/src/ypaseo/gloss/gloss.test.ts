import { describe, expect, it } from "vitest";
import {
  parseGloss,
  parseGlossFence,
  unbrokenIpa,
  withIpa,
  withoutIpaJoiners,
  type GlossMode,
} from "./gloss.js";

describe("parseGlossFence", () => {
  it.each([
    ["gloss-de", { language: "de", mode: "plain" }],
    ["gloss-de-DE", { language: "de-DE", mode: "plain" }],
    ["gloss-de-hidden", { language: "de", mode: "hidden" }],
    ["gloss-de-AT-later", { language: "de-AT", mode: "hidden" }],
    ["gloss-zh-Hant", { language: "zh-Hant", mode: "plain" }],
    ["gloss-pt-BR-quiz", { language: "pt-BR", mode: "quiz" }],
    ["gloss-de-open", { language: "de", mode: "open" }],
    ["gloss", null],
    ["gloss-", null],
    ["glossary", null],
    ["", null],
  ])("reads %s", (fence, expected) => {
    expect(parseGlossFence(fence)).toEqual(expected);
  });
});

describe("listening pieces", () => {
  const pieces = (source: string) =>
    parseGloss(source, "de", "hidden").words.map((word) => word.pieces);
  it("uses only the cuts, in any order, at every occurrence", () => {
    expect(
      pieces("„Zugfahrt!“ | heute | ZUGFAHRT | Gleis2\n+ gleis‧2 | - | Zug+fahrt | frem·d"),
    ).toEqual([["„Zug", "fahrt!“"], ["heute"], ["ZUG", "FAHRT"], ["Gleis", "2"]]);
    expect(pieces("+ die | zuG·fahrt | ist | kurz\nDie | Zugfahrt | ist | kurz.")).toEqual([
      ["Die"],
      ["Zug", "fahrt"],
      ["ist"],
      ["kurz."],
    ]);
  });
  it("counts NFC letters and keeps spaces, hyphens and punctuation with the text", () => {
    expect(pieces("Gru\u0308ntee, | im Zug, heute | U-Bahn | !\n+ grün·tee | heu·te")).toEqual([
      ["Grün", "tee,"],
      ["im", " Zug,", " heu", "te"],
      ["U-", "Bahn"],
      [],
    ]);
    expect(pieces("Grüntee\n+ Gru\u0308n·tee")).toEqual([["Grün", "tee"]]);
  });
  it("ignores empty cuts and mismatches, and keeps a signed number", () => {
    expect(pieces("+3 | Zugfahrt\n+ zug··fahrt | zug·fahrten | ·zugfahrt | zugfahrt·")).toEqual([
      ["+3"],
      ["Zugfahrt"],
    ]);
    expect(parseGloss("Zugfahrt\n+ Zug·fahrt", "de")).toEqual(parseGloss("Zugfahrt", "de"));
  });
});

it("gives each piece the pronunciation the program cut for it", () => {
  const gloss = parseGloss("Die | Haustür\n- | ˈhaʊ̯styːɐ̯\n+ Haus·tür", "de", "hidden");
  const parts = (pieces?: string[][]) =>
    withIpa(gloss, ["diː", "ˈhaʊ̯sˌtyːɐ̯"], pieces).words.map(({ pieceIpa }) => pieceIpa);
  expect(parts([[], ["ˈhaʊ̯s", "ˌtyːɐ̯"]])).toEqual([undefined, ["ˈhaʊ̯s", "ˌtyːɐ̯"]]);
  for (const unknown of [undefined, [[], []], [[], ["ˈhaʊ̯sˌtyːɐ̯"]]])
    expect(parts(unknown)).toEqual([undefined, undefined]);
});

describe("words cut in the first row", () => {
  const source = "Die | Haus·tür | ist | ab·geschlossen.";
  const meanings = "the | house·door = front door | is | off·locked = locked";
  const parts = (rows: string, mode?: GlossMode, language = "de") =>
    parseGloss(rows, language, mode).words.map((word) => [
      word.word,
      word.pieces.join("+"),
      word.pieceMeanings?.join("+"),
      word.meaning,
    ]);
  const read = [
    ["Haustür", "Haus+tür", "house+door", "front door"],
    ["abgeschlossen.", "ab+geschlossen.", "off+locked", "locked"],
  ];

  it("gives each part its meaning on the cards that show parts", () => {
    for (const mode of ["plain", "quiz", "open", "hidden"] as const) {
      const [die, door, , locked] = parts(`${source}\n${meanings}`, mode);
      expect([door, locked]).toEqual(read);
      expect(die).toEqual(["Die", mode === "hidden" ? "Die" : "", undefined, "the"]);
    }
    expect(parseGloss(source, "de").sentence).toBe("Die Haustür ist abgeschlossen.");
  });

  it("takes only the cuts out for an exercise", () => {
    for (const mode of ["write", "order", "blank", "speak"] as const)
      expect(parts(`Haus·tür | mein·[em]\nhouse·door = front door | my`, mode)).toEqual([
        ["Haustür", "", undefined, "front door"],
        ["mein[em]", "", undefined, "my"],
      ]);
  });

  it("cuts once at a hyphen, and cuts the spaces and hyphens of a word that is cut", () => {
    const one = (cell: string, mode?: GlossMode) => parts(cell, mode)[0]!.slice(0, 2);
    for (const train of ["8-·Uhr-·Zug", "8·-Uhr·-Zug", "8-Uhr-·Zug"])
      expect(one(train)).toEqual(["8-Uhr-Zug", "8-+Uhr-+Zug"]);
    expect(one("8-Uhr-Zug", "hidden")).toEqual(["8-Uhr-Zug", "8-+Uhr-+Zug"]);
    expect(one("20-·Uhr-·Nach·richten!")[1]).toBe("20-+Uhr-+Nach+richten!");
    // Uncut, it stays one box.
    expect(one("8-Uhr-Zug")).toEqual(["8-Uhr-Zug", ""]);
    expect(parts("U-Bahn\nunder·train = subway")[0]).toEqual([
      "U-Bahn",
      "U-+Bahn",
      "under+train",
      "subway",
    ]);
  });

  it("cuts where the dot stands, and never shows it", () => {
    expect(parts("Wie | geht·'s? | „Gru\u0308n·tee“ | 3 · 4 | a··b")).toEqual([
      ["Wie", "", undefined, ""],
      ["geht's?", "geht+'s?", undefined, ""],
      ["„Gru\u0308ntee“", "„Grün+tee“", undefined, ""],
      ["3 · 4", "", undefined, ""],
      ["ab", "a+b", undefined, ""],
    ]);
  });

  it("leaves the letter of Catalan alone", () => {
    expect(parts("la | col·lega\nthe | colleague", "hidden", "ca-ES")[1]).toEqual([
      "col·lega",
      "col·lega",
      undefined,
      "colleague",
    ]);
  });

  it("keeps the whole meaning when the parts do not fit, and a part may have none", () => {
    const meaning = (cell: string, word = "er·wischt") => parts(`${word}\n${cell}`)[0]!.slice(2);
    expect(meaning("-·caught = managed to catch")).toEqual(["+caught", "managed to catch"]);
    expect(meaning("a·b·c = caught")).toEqual([undefined, "caught"]);
    expect(meaning("a = caught")).toEqual([undefined, "caught"]);
    expect(meaning("-·- = caught")).toEqual([undefined, "caught"]);
    expect(meaning("caught")).toEqual([undefined, "caught"]);
    expect(meaning("a·b = caught", "erwischt")).toEqual([undefined, "caught"]);
    expect(meaning("x = 3", "x=3")).toEqual([undefined, "x = 3"]);
  });

  it("keeps the pronunciation behind a cut word", () => {
    const [phone] = parseGloss("Smart·phone /ˈsmaːɐ̯tfoʊ̯n/!\nsmart·phone = smartphone", "de").words;
    expect(phone).toEqual({
      word: "Smartphone!",
      pieces: ["Smart", "phone!"],
      ipa: "ˈsmaːɐ̯tfoʊ̯n",
      written: { word: "Smartphone /ˈsmaːɐ̯tfoʊ̯n/!", ipa: "" },
      meaning: "smartphone",
      pieceMeanings: ["smart", "phone"],
    });
  });

  it("never shows a dot while the word arrives", () => {
    for (let end = 1; end <= source.length; end++)
      expect(parseGloss(source.slice(0, end), "de").sentence).not.toContain("·");
  });

  it("still takes the cuts from a line of their own", () => {
    expect(
      parts("Haustür | Früh·stück\n- | -\nfront door | breakfast\n+ Haus·tür", "hidden"),
    ).toEqual([
      ["Haustür", "Haus+tür", undefined, "front door"],
      ["Frühstück", "Früh+stück", undefined, "breakfast"],
    ]);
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
        { pieces: [], word: "Guten", ipa: "ˈɡuːtn̩", meaning: "good" },
        { pieces: [], word: "Morgen!", ipa: "ˈmɔʁɡn̩", meaning: "morning" },
      ],
    });
  });

  it("keeps every cell when the rows have different lengths", () => {
    expect(parseGloss("Hola | amigo\nˈola\nhello | friend | extra", "es").words).toEqual([
      { pieces: [], word: "Hola", ipa: "ˈola", meaning: "hello" },
      { pieces: [], word: "amigo", ipa: "", meaning: "friend" },
      { pieces: [], word: "", ipa: "", meaning: "extra" },
    ]);
  });

  it("reads a dash as nothing, for a cell and for a row", () => {
    const gloss = parseGloss("| Hola | , | Ana |\n-\nhello | - | Ana", "es");
    expect(gloss.ipa).toBe("");
    expect(gloss.words[1]).toEqual({ pieces: [], word: ",", ipa: "", meaning: "" });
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

  it("takes the pronunciation behind a word out of it", () => {
    const rows = "Ich | bin | Anna /ˈana/ | Petersen /ˈpeːtɐzn̩/.\nI | am | Anna | Petersen";
    const gloss = parseGloss(rows, "de");
    expect(gloss).toMatchObject({ sentence: "Ich bin Anna Petersen.", ipa: "ˈana ˈpeːtɐzn̩" });
    expect(gloss.words.map(({ word, ipa, meaning }) => [word, ipa, meaning])).toEqual([
      ["Ich", "", "I"],
      ["bin", "", "am"],
      ["Anna", "ˈana", "Anna"],
      ["Petersen.", "ˈpeːtɐzn̩", "Petersen"],
    ]);
    expect(gloss.words.map(({ written }) => written)).toEqual([
      undefined,
      undefined,
      { word: "Anna /ˈana/", ipa: "" },
      { word: "Petersen /ˈpeːtɐzn̩/.", ipa: "" },
    ]);
  });

  it("prefers it to the one in the second row, and joins several in a cell", () => {
    const [first, second] = parseGloss(
      "Anna /ˈana/ Berg /bɛʁk/! | ja\nx | jaː\nA. B. | yes",
      "de",
    ).words;
    expect(first).toMatchObject({ word: "Anna Berg!", ipa: "ˈana bɛʁk", meaning: "A. B." });
    expect(first!.written).toEqual({ word: "Anna /ˈana/ Berg /bɛʁk/!", ipa: "x" });
    expect(second).toMatchObject({ word: "ja", ipa: "jaː" });
  });

  it("leaves other slashes alone", () => {
    const text = "und/oder | 50 km/h | 1 / 2 / 3 | /ja/ | eins /zwei/drei";
    expect(parseGloss(text, "de").words.map(({ word }) => word)).toEqual(text.split(" | "));
  });

  it("cuts a word on a listening card without its pronunciation", () => {
    const { words } = parseGloss("Haustür /ˈhaʊ̯styːɐ̯/!\ndoor\n+ Haus·tür", "de", "hidden");
    expect(words[0]).toMatchObject({ pieces: ["Haus", "tür!"], meaning: "door" });
  });

  it("reads two rows as words and meanings, unless the second has only dashes", () => {
    const shown = (source: string) =>
      parseGloss(source, "de").words.map(({ ipa, meaning }) => [ipa, meaning]);
    expect(shown("Ja | Anna\nyes | -")).toEqual([
      ["", "yes"],
      ["", ""],
    ]);
    expect(shown("Ja | Anna\n- | -")).toEqual([
      ["", ""],
      ["", ""],
    ]);
    expect(shown("Ja | Anna\n-\nyes | Anna")).toEqual([
      ["", "yes"],
      ["", "Anna"],
    ]);
  });

  it("never shows a pronunciation as text while it arrives", () => {
    const source = "Ich | bin | Anna /ˈana bɛʁk/.";
    for (let end = 1; end < source.length; end++)
      expect(parseGloss(source.slice(0, end), "de").sentence).not.toContain("/");
  });

  it("reads a block that has only begun to arrive", () => {
    expect(parseGloss("", "de").words).toEqual([]);
    expect(parseGloss("Guten | Mor", "de").sentence).toBe("Guten Mor");
  });
});

it("takes other pronunciations into the words and the sentence, and keeps its own for empty ones", () => {
  const gloss = parseGloss("Der | Schlüssel | da\nder | ˈʃlʏsəl | -\n-", "de");
  const checked = withIpa(gloss, ["deːɐ̯", "", ""]);
  expect(checked.ipa).toBe("deːɐ̯ ˈʃlʏsəl");
  expect(checked.words.map(({ ipa }) => ipa)).toEqual(["deːɐ̯", "ˈʃlʏsəl", ""]);
  expect(checked.words[0]!.word).toBe("Der");
});
