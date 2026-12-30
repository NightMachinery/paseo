import { describe, expect, it } from "vitest";
import { prepareMarkdownSource } from "@/components/markdown/source";
import { createMarkdownClipboardContent } from "@/utils/rich-clipboard";
import { spokenText, spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import {
  messagesWithSpeech,
  nativeSayTargets,
  parseSayUrl,
  withAskedSayLinks,
  withoutSayLinks,
} from "./say-link";
import type { StreamItem } from "@/types/stream";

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

  it("shows which ones are marked to ask about", () => {
    const source = adapt("[Hola](say:es) and [Adiós](say:es)");
    const marked = withAskedSayLinks(source, (text) => text === "Adiós");
    expect(marked).toContain("[Hola\u00a0🔊](say:es?Hola)");
    expect(marked).toContain("[Adiós\u00a0❓](say:es?Adi%C3%B3s)");
    expect(withAskedSayLinks(source, () => false)).toBe(source);
  });

  it("leaves code alone, and web sources", () => {
    expect(adapt("`[Hola](say:es)`")).toBe("`[Hola](say:es)`");
    expect(prepareMarkdownSource("[Hola](say:es)").render()).toBe("[Hola](say:es)");
  });
});

it("finds the messages with something to hear, by a play link or a card", () => {
  const message = (id: string, text: string): StreamItem => ({
    kind: "assistant_message",
    id,
    text,
    timestamp: new Date(0),
  });
  const found = messagesWithSpeech([
    message("link", "Say [Hola](say:es)."),
    message("card", "Look:\n\n```gloss-es\nHola\n```"),
    message("prose", "I will use a gloss-es card and see [the docs](https://example.com)."),
  ]);
  expect([...found]).toEqual(["link", "card"]);
});
