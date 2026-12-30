import { expect, it } from "vitest";
import { splitMermaidFences } from "@/components/markdown/fence/mermaid/segments";
import { stabilizeStreamingMarkdown } from "@/components/markdown/streaming";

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
