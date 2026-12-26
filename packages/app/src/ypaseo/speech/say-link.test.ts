import { describe, expect, it } from "vitest";
import { prepareMarkdownSource } from "@/components/markdown/source";
import { createMarkdownClipboardContent } from "@/utils/rich-clipboard";
import { nativeSayTargets, parseSayUrl, spokenText, spokenWord, withoutSayLinks } from "./say-link";

describe("parseSayUrl", () => {
  it.each([
    ["say:de", { language: "de", label: null }],
    ["say:de-DE", { language: "de-DE", label: null }],
    ["SAY:pt-BR?Ol%C3%A1", { language: "pt-BR", label: "Olá" }],
    ["say:", null],
    ["say:de/../x", null],
    ["https://example.com", null],
  ])("reads %s", (url, expected) => {
    expect(parseSayUrl(url)).toEqual(expected);
  });
});

it("reads a label without its quotes", () => {
  expect(spokenText(" „Guten  Morgen!“ ")).toBe("Guten Morgen!");
  expect(spokenText("«¿Qué tal?»")).toBe("¿Qué tal?");
});

it("reads a word without the sentence's punctuation", () => {
  expect(spokenWord("„Morgen!“")).toBe("Morgen");
  expect(spokenWord("geht’s?")).toBe("geht’s");
  expect(spokenWord("…")).toBe("");
});

describe("withoutSayLinks", () => {
  it("leaves the label", () => {
    expect(withoutSayLinks("**[Guten Tag.](say:de)** and [docs](https://example.com)")).toBe(
      "**Guten Tag.** and [docs](https://example.com)",
    );
  });

  it("keeps an example inside code", () => {
    const example = "`[Hola](say:es)` and\n```\n[Hola](say:es)\n```\n";
    expect(withoutSayLinks(example)).toBe(example);
  });

  it("applies to a copied message", () => {
    expect(createMarkdownClipboardContent("[Hola](say:es)").plainText).toBe("Hola");
  });
});

describe("a say link for the native text view", () => {
  const adapt = (source: string) =>
    prepareMarkdownSource(source, "/repo", { sayLabelInUrl: true }).render();

  it("carries its spoken label in the URL", () => {
    expect(adapt("- [„Guten **Morgen**“](say:de)")).toBe(
      "- [„Guten **Morgen**“\u00a0🔊](say:de?Guten%20Morgen)",
    );
  });

  it("works in a table and beside other links", () => {
    expect(
      adapt("| a | b |\n|---|---|\n| [Hola (tú)](say:es) | [x](https://example.com) |"),
    ).toContain("| [Hola (tú)\u00a0🔊](say:es?Hola%20%28t%C3%BA%29) | [x](https://example.com) |");
  });

  it("tells what can be heard in it", () => {
    const source = adapt("[Hola (tú)](say:es) and [x](https://example.com), [Guten Tag](say:de)");
    expect(nativeSayTargets(source)).toEqual([
      { text: "Hola (tú)", language: "es" },
      { text: "Guten Tag", language: "de" },
    ]);
  });

  it("leaves code alone, and web sources", () => {
    expect(adapt("`[Hola](say:es)`")).toBe("`[Hola](say:es)`");
    expect(prepareMarkdownSource("[Hola](say:es)").render()).toBe("[Hola](say:es)");
  });
});
