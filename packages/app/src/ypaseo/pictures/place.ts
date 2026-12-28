// YPaseo fork: see YPASEO.md. Puts a placeholder where a held picture stands in its Markdown: a
// fence, which becomes a box, or in the middle of other text a link.
import type { Nodes, Root } from "mdast";
import {
  heldPictureLabel,
  heldPictureUrl,
  PICTURE_FENCE,
  type HeldPicture,
} from "./remote-picture";

interface Span {
  start: number;
  end: number;
}

export interface PicturePlace extends Span {
  /** The link around it. */
  link?: Span & { onlyPictures: boolean };
  /** It has a line of the text's outermost level to itself, so a box can take its place. */
  standsAlone: boolean;
}

const spanOf = (node: Nodes): Span => ({
  start: node.position?.start.offset ?? -1,
  end: node.position?.end.offset ?? -1,
});

const isPicture = (node: Nodes) => node.type === "image" || node.type === "imageReference";

const isBlank = (node: Nodes) => node.type === "text" && node.value.trim() === "";

export function picturePlace(tree: Root, source: string, span: Span): PicturePlace {
  let link: PicturePlace["link"];
  let parent: Nodes = tree;
  const block = childAround(tree, span);
  for (let node = block; node && !isPicture(node); node = childAround(node, span)) {
    if (node.type === "link" || node.type === "linkReference") {
      const { children } = node;
      const onlyPictures = children.every((child) => isPicture(child) || isBlank(child));
      link = { ...spanOf(node), onlyPictures };
    } else {
      parent = node;
    }
  }
  const { start, end } = link ?? span;
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const standsAlone =
    block?.type === "paragraph" &&
    parent === block &&
    /^ {0,3}$/.test(source.slice(lineStart, start)) &&
    /^[ \t]*(?:\r?\n|$)/.test(source.slice(end));
  return { ...span, link, standsAlone };
}

function childAround(node: Nodes, span: Span): Nodes | undefined {
  if (!("children" in node)) return undefined;
  return node.children.find((child) => {
    const { start, end } = spanOf(child);
    return start <= span.start && end >= span.end;
  });
}

interface Edit extends Span {
  text: string;
}

export function holdPictures(
  source: string,
  places: readonly PicturePlace[],
  heldPictures: readonly (HeldPicture | undefined)[],
  escape: (text: string) => string,
): { edits: Edit[]; keeps: (edit: Span) => boolean } {
  const edits: Edit[] = [];
  const replacedLinks: Span[] = [];
  const inLinks = new Map<number, { place: PicturePlace; held: HeldPicture | undefined }[]>();
  places.forEach((place, index) => {
    const held = heldPictures[index];
    if (place.link) {
      const { start } = place.link;
      inLinks.set(start, [...(inLinks.get(start) ?? []), { place, held }]);
    } else if (held) {
      const text = place.standsAlone ? boxFor(held) : linkFor(held, escape);
      edits.push({ start: place.start, end: place.end, text: guard(source, place) + text });
    }
  });
  // A link cannot hold a link, and a tap on the placeholder must not open the one around it.
  for (const inLink of inLinks.values()) {
    const { link, standsAlone } = inLink[0]!.place;
    const held = inLink.flatMap((picture) => picture.held ?? []);
    if (!link || held.length === 0) continue;
    if (link.onlyPictures && held.length === inLink.length) {
      const [first, ...others] = held;
      const text =
        standsAlone && others.length === 0
          ? boxFor(first!)
          : held.map((picture) => linkFor(picture, escape)).join(" ");
      edits.push({ start: link.start, end: link.end, text: guard(source, link) + text });
      replacedLinks.push(link);
      continue;
    }
    for (const picture of inLink) {
      if (!picture.held) continue;
      const { start, end } = picture.place;
      edits.push({ start, end, text: escape(oneLine(picture.held.alt)) });
    }
    const after = held.map((picture) => ` ${linkFor({ ...picture, alt: "" }, escape)}`).join("");
    edits.push({ start: link.end, end: link.end, text: after });
  }
  const keeps = (edit: Span) =>
    !replacedLinks.some((link) => edit.start >= link.start && edit.end <= link.end);
  return { edits, keeps };
}

/** Behind a "!" a link would be read as a picture. */
function guard(source: string, { start }: Span): string {
  return source[start - 1] === "!" ? "\u2060" : "";
}

function boxFor(held: HeldPicture): string {
  return `\`\`\`${PICTURE_FENCE}\n${held.id}\n\`\`\``;
}

function linkFor(held: HeldPicture, escape: (text: string) => string): string {
  const alt = oneLine(held.alt);
  const words = alt ? ` “${escape(alt)}”` : "";
  return `[🖼\u00a0${escape(heldPictureLabel(held))}](${heldPictureUrl(held.id)})${words}`;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
