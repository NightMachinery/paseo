import { fromMarkdown } from "mdast-util-from-markdown";
import type { Definition, RootContent } from "mdast";
// YPaseo fork: see YPASEO.md (word cards, pictures from the internet).
import { parseGlossFence } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { PICTURE_FENCE } from "@/ypaseo/pictures/remote-picture";

export interface Segment {
  kind: "markdown" | "mermaid" | "gloss" | "picture";
  id: string;
  source: string;
  /** The fence of a gloss block. */
  fence?: string;
}

function fenceKind(
  language: string | null | undefined,
): Exclude<Segment["kind"], "markdown"> | null {
  if (language?.toLowerCase() === "mermaid") return "mermaid";
  if (language === PICTURE_FENCE) return "picture";
  return parseGlossFence(language) ? "gloss" : null;
}

/** Native enriched-markdown has no fenced-block override. Only diagrams and glosses leave its engine. */
export function splitMermaidFences(markdown: string): Segment[] {
  if (!/mermaid|gloss-|ypaseo-picture/i.test(markdown))
    return [{ kind: "markdown", id: "0", source: markdown }];
  const segments: Segment[] = [];
  const definitions = new Map<string, Definition>();
  let cursor = 0;
  function visit(node: RootContent): void {
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
    const kind = node.type === "code" ? fenceKind(node.lang) : null;
    if (kind && node.type === "code" && node.position) {
      const start = node.position.start.offset!;
      const end = node.position.end.offset!;
      if (start > cursor)
        segments.push({
          kind: "markdown",
          id: String(segments.length),
          source: markdown.slice(cursor, start),
        });
      segments.push({
        kind,
        id: String(segments.length),
        source: node.value,
        ...(kind === "gloss" ? { fence: node.lang! } : {}),
      });
      cursor = end;
    } else if ("children" in node) node.children.forEach(visit);
  }
  const tree = fromMarkdown(markdown);
  tree.children.forEach(visit);
  if (cursor < markdown.length || segments.length === 0)
    segments.push({
      kind: "markdown",
      id: String(segments.length),
      source: markdown.slice(cursor),
    });
  // Prepend the document's first definitions after splitting, so fragment-local
  // duplicates cannot override them. Original source slices and fence offsets stay intact.
  if (segments.some((segment) => segment.kind !== "markdown")) {
    const referenceSource = [...definitions.values()]
      .map((node) => {
        const label = node.identifier.replace(/[\\[\]]/g, "\\$&");
        const url = node.url.replace(/[\\<>]/g, "\\$&");
        const title = node.title ? ` "${node.title.replace(/[\\"]/g, "\\$&")}"` : "";
        return `[${label}]: <${url}>${title}`;
      })
      .join("\n");
    if (referenceSource)
      for (const segment of segments) {
        if (segment.kind === "markdown") segment.source = `${referenceSource}\n\n${segment.source}`;
      }
  }
  return segments;
}
