import {
  parseMarkdownSync,
  preloadMarkdownParser,
} from "react-native-enriched-markdown/src/web/parseMarkdown";
import type { ASTNode } from "react-native-enriched-markdown/src/web/types";
import { beforeAll, describe, expect, it } from "vitest";
import { splitMermaidFences } from "@/components/markdown/fence/mermaid/segments";
import { prepareMarkdownSource } from "@/components/markdown/source";
import { OFFERED, plantedReply } from "./planted-replies";
import { heldPictureId, remotePicture } from "./remote-picture";

const FLAGS = {
  underline: false,
  latexMath: false,
  superscript: false,
  subscript: false,
  highlight: false,
  hardSoftBreaks: true,
  preserveBlankLines: false,
  admonitions: true,
};

/** The Markdown the engine gets while no picture has been tapped. */
function held(source: string): string {
  const prepared = prepareMarkdownSource(source, undefined, { supportsSvg: true });
  const pictures = prepared.images.map(({ source: address, alt }, index) => {
    const picture = remotePicture(address);
    return picture ? { ...picture, alt, id: `id-${index}`, failed: false } : undefined;
  });
  const others = new Set(
    prepared.images.flatMap((image, index) => (pictures[index] ? [] : [image.source])),
  );
  return prepared.render(new Map(), others, new Set(), pictures);
}

function nodesOf(markdown: string): ASTNode[] {
  const all = (node: ASTNode): ASTNode[] => [node, ...(node.children ?? []).flatMap(all)];
  return all(parseMarkdownSync(markdown, FLAGS)!);
}

beforeAll(() => preloadMarkdownParser());

describe("remotePicture", () => {
  it.each([
    ["https://github.com@evil.example/x.png", "evil.example"],
    ["https://github.com%2f@evil.example/x.png", "evil.example"],
    ["https:\\\\evil.example\\github.com/x.png", "evil.example"],
    ["HTTPS:evil.example/x.png", "evil.example"],
    ["  https://Evil.Example:8443/x.png ", "evil.example:8443"],
    ["http://2130706433/x", "127.0.0.1"],
    ["https://gіthub.com/x.png", "xn--gthub-n2e.com"],
  ])("names the host that %s reaches", (source, host) => {
    expect(remotePicture(source)?.host).toBe(host);
  });

  it.each([
    "/a.png",
    "//evil.example/a.png",
    "file:///a.png",
    "data:image/png;base64,AA",
    "https://",
  ])("leaves %s alone", (source) => expect(remotePicture(source)).toBeNull());

  it("spells an address so that Markdown reads it back unchanged", () => {
    const { address } = remotePicture("https://a.example/<b>?x=1&copy;=2&amp;y=\\_z#ü")!;
    const image = nodesOf(`![](<${address}>)`).find((node) => node.type === "Image");
    expect(image?.attributes?.url).toBe(address);
  });
});

describe("pictures that wait for a tap", () => {
  it("gives the engine none of the planted addresses as a picture", () => {
    const nodes = nodesOf(held(plantedReply("http://evil.example")));
    expect(nodes.filter((node) => node.type === "Image" || node.type === "Video")).toEqual([]);
    const links = nodes.filter((node) =>
      heldPictureId(node.attributes?.url ?? "")?.startsWith("id-"),
    );
    const boxes = nodes.filter(
      (node) => node.type === "CodeBlock" && node.attributes?.language === "ypaseo-picture",
    );
    // One of the boxes is the fence the reply forged.
    expect(links.length + boxes.length - 1).toBe(OFFERED.length);
  });

  it("puts a box where a picture has a line of its own, on native too", () => {
    const markdown = held("Before\n![a](https://evil.example/x.png)\nAfter");
    expect(splitMermaidFences(markdown).map(({ kind, source }) => [kind, source.trim()])).toEqual([
      ["markdown", "Before"],
      ["picture", "id-0"],
      ["markdown", "After"],
    ]);
  });

  it("writes the label itself and keeps the agent's words apart from it", () => {
    expect(held("See ![Picture from github.com](https://github.com@evil.example/x.png) here")).toBe(
      "See [🖼\u00a0Picture from evil\\.example](ypaseo-picture:id-0) “Picture from github\\.com” here",
    );
  });

  it("does not let an alt text end the label or the table cell it stands in", () => {
    const nodes = nodesOf(
      held("| a |\n|---|\n| ![x](https://e.example/1) |\n\n![](https://e.example/2) b"),
    );
    expect(nodes.filter((node) => node.type === "Link")).toHaveLength(2);
    const tricky = nodesOf(held("z ![a\\]\\(https://a.example\\) \\[b](https://e.example/3)"));
    const urls = tricky.filter((node) => node.type === "Link").map((node) => node.attributes?.url);
    expect(urls).toEqual(["ypaseo-picture:id-0"]);
  });

  it("takes a picture out of the link around it", () => {
    const only = nodesOf(held("[![a](https://e.example/1)](https://e.example/target)"));
    expect(only.some((node) => node.type === "Link")).toBe(false);
    const mixed = held("[words ![a](https://e.example/1) more](https://e.example/target) end");
    const links = nodesOf(mixed).filter((node) => node.type === "Link");
    expect(links.map((node) => node.attributes?.url)).toEqual([
      "https://e.example/target",
      "ypaseo-picture:id-0",
    ]);
  });
});
