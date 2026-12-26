// YPaseo fork: see YPASEO.md. `[Guten Morgen.](say:de)`: a link whose label can be heard. The
// destination names the label's language as a BCP-47 tag. On web the label is read from the page;
// native link events carry only the URL, so there the label travels in it (`say:de?Guten%20Morgen`).
import type { Link, Nodes } from "mdast";
import { getAssistantReply, getStreamItemMessageId, type StreamItem } from "@/types/stream";

const SAY_SCHEME = "say:";
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
const QUOTES = "\"'`„“”‚‘’«»‹›「」『』";
const SURROUNDING_QUOTES = new RegExp(`^[\\s${QUOTES}]+|[\\s${QUOTES}]+$`, "g");
// Code first, so an example of the syntax inside code stays as written.
const CODE_OR_SAY_LINK = /(`+)[\s\S]*?\1|(?<!!)\[((?:[^[\]\\]|\\.)*)\]\(<?say:[^()\s>]*>?\)/gi;

export function isLanguageTag(value: string): boolean {
  return LANGUAGE_PATTERN.test(value);
}

export function isSayUrl(url: string): boolean {
  return url.toLowerCase().startsWith(SAY_SCHEME);
}

/** Null when the URL names no language: the label then stays plain text. */
export function parseSayUrl(url: string): { language: string; label: string | null } | null {
  if (!isSayUrl(url)) return null;
  const query = url.indexOf("?");
  const language = url.slice(SAY_SCHEME.length, query < 0 ? undefined : query);
  if (!isLanguageTag(language)) return null;
  return { language, label: query < 0 ? null : decode(url.slice(query + 1)) };
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** What is read aloud of a label: its text without surrounding quotes. */
export function spokenText(label: string): string {
  return label.replace(/\s+/g, " ").replace(SURROUNDING_QUOTES, "");
}

/** A single word, without the punctuation the sentence put around it. */
export function spokenWord(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function textOf(node: Nodes): string {
  if ("value" in node) return node.value;
  if (node.type === "break") return " ";
  return "children" in node ? node.children.map(textOf).join("") : "";
}

/** The end of a `say:` link's source, for a client that only learns the URL of a pressed link. */
export function nativeSayLinkEnd(node: Link): { labelEnd: number; text: string } | null {
  const say = parseSayUrl(node.url);
  const labelEnd = node.children.at(-1)?.position?.end.offset;
  const label = spokenText(textOf(node));
  if (!say || labelEnd === undefined || !label) return null;
  const encoded = encodeURIComponent(label).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"));
  // The space does not break, so the mark stays with the label's last word.
  return { labelEnd, text: `\u00a0🔊](${SAY_SCHEME}${say.language}?${encoded})` };
}

/** The same Markdown with the marks of the links whose text `asked` accepts turned into ❓. */
export function withAskedSayLinks(markdown: string, asked: (text: string) => boolean): string {
  return markdown.replace(/🔊\]\((say:[^()\s]+)\)/gu, (link, url: string) => {
    const label = parseSayUrl(url)?.label;
    return label && asked(label) ? `❓](${url})` : link;
  });
}

/** What the links that {@link nativeSayLinkEnd} rewrote will speak. */
export function nativeSayTargets(markdown: string): { text: string; language: string }[] {
  const urls = markdown.match(/(?<=\]\()say:[^()\s]+(?=\))/g) ?? [];
  return urls.flatMap((url) => {
    const say = parseSayUrl(url);
    return say?.label ? [{ text: say.label, language: say.language }] : [];
  });
}

/** Markdown for the clipboard: a `say:` link means nothing anywhere else, so its label stands. */
export function withoutSayLinks(markdown: string): string {
  if (!/\]\(<?say:/i.test(markdown)) return markdown;
  return markdown.replace(CODE_OR_SAY_LINK, (match, code, label) => (code ? match : label));
}

const SPEECH_MARKUP = /\]\(<?say:|^[ \t]*(?:`{3,}|~{3,})gloss-/im;

/** The ids of the replies that hold a play button or a card. */
export function messagesWithSpeech(items: readonly StreamItem[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const item of items) {
    const reply = getAssistantReply(item);
    if (reply && SPEECH_MARKUP.test(reply.text)) ids.add(getStreamItemMessageId(item));
  }
  return ids;
}
