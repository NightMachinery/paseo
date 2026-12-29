// YPaseo fork: see YPASEO.md. The `gloss-<language>` code block: one sentence, word by word.
//
//   ```gloss-de
//   Guten | Morgen!
//   ˈɡuːtn̩ | ˈmɔʁɡn̩
//   good | morning
//   = Good morning!
//   @ Anna
//   ```
//
// `=` starts the translation and `@` names the speaker. Lines with a marker not known here are
// skipped, so that a later addition does not break the card in this version.
// The Markdown engine hands over only the first word of a fence line.
import { isLanguageTag } from "./say-link";

/** A last part of 5 to 8 letters names a kind of card, not a variant of the language. */
const FENCE_PATTERN = /^gloss-(.+?)(?:-(quiz|open|[a-z]{5,8}))?$/i;
const MODES = ["plain", "open", "quiz", "hidden", "write", "blank", "order", "speak"] as const;
const NOTHING = "-";
/** Languages written without spaces between words. */
const UNSPACED = new Set(["ja", "km", "lo", "my", "th", "yue", "zh"]);

/** `write`, `blank`, `order` and `speak` are exercises (exercise.ts): the reader answers them. */
export type GlossMode = (typeof MODES)[number];

export interface GlossFence {
  language: string;
  mode: GlossMode;
}

export interface GlossWord {
  word: string;
  pieces: string[];
  ipa: string;
  /** The pronunciation of each piece, where the host's program knows them. */
  pieceIpa?: string[];
  meaning: string;
}

export interface Gloss {
  /** Empty when the block names nobody. */
  speaker: string;
  sentence: string;
  ipa: string;
  translation: string;
  words: GlossWord[];
}

export function parseGlossFence(fence: string | null | undefined): GlossFence | null {
  const match = FENCE_PATTERN.exec(fence?.trim() ?? "");
  const language = match?.[1];
  if (!language || !isLanguageTag(language)) return null;
  const mode = match[2]?.toLowerCase();
  if (!mode) return { language, mode: "plain" };
  // A kind that a later version knows may hold an answer, so it stays covered here.
  return { language, mode: MODES.find((known) => known === mode) ?? "hidden" };
}

/** The words as one line of text. */
export function joinWords(words: readonly string[], language: string): string {
  return words.join(UNSPACED.has(language.split("-")[0]!.toLowerCase()) ? "" : " ");
}

const joinIpa = (ipa: readonly string[]) => ipa.filter(Boolean).join(" ");

function cells(line: string | undefined): string[] {
  if (!line) return [];
  const row = line.replace(/^\|/, "").replace(/\|$/, "");
  return row.split("|").map((cell) => {
    const text = cell.trim();
    return text === NOTHING ? "" : text;
  });
}

/** A number may follow such a sign in ordinary text: `#1`, `+3`, `~5`. */
const UNKNOWN_MARKER = /^[#%~&*^+!<>](?!\d)/;

const WORD_JOINER = "\u2060";

/** IPA as shown: a line may end before a stress mark (ˈ ˌ), even inside a word, so join it on. */
export function unbrokenIpa(ipa: string): string {
  return ipa.replace(/(?<=\S)(?=[ˈˌ])/gu, WORD_JOINER);
}

/** Text copied from the page, without what {@link unbrokenIpa} added. */
export function withoutIpaJoiners(text: string): string {
  return text.replace(/\u2060(?=[ˈˌ])/gu, "");
}

/** The card with other pronunciations, one for each of its words. An empty one changes nothing. */
export function withIpa(
  gloss: Gloss,
  ipa: readonly string[],
  pieces: readonly string[][] = [],
): Gloss {
  const words = gloss.words.map((word, index) => {
    const changed = { ...word, ipa: ipa[index] || word.ipa };
    const parts = pieces[index];
    return parts && parts.length > 1 && parts.length === word.pieces.length
      ? Object.assign(changed, { pieceIpa: parts })
      : changed;
  });
  return { ...gloss, words, ipa: joinIpa(words.map((word) => word.ipa)) };
}

const letters = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

function addCuts(cuts: Map<string, number[]>, entry: string) {
  const parts = entry.split(/[·+‧]/u).map(letters);
  if (parts.length < 2 || parts.some((part) => !part)) return;
  let length = 0;
  cuts.set(
    parts.join(""),
    parts.slice(0, -1).map((part) => (length += Array.from(part).length)),
  );
}

/** Only cut the original spelling. A space goes with the following word, a hyphen with the preceding one. */
function piecesOf(cell: string, cuts: Map<string, number[]>): string[] {
  const pieces: string[] = [];
  const whole = cuts.get(letters(cell));
  let offset = 0;
  let start = 0;
  for (const token of cell.matchAll(/[^\s\-‐‑]+/gu)) {
    const word = token[0];
    const key = letters(word);
    if (!key) continue;
    const local = cuts.get(key);
    const positions = Array.from(word.matchAll(/[\p{L}\p{N}]/gu), (match) => match.index);
    for (const [index, position] of positions.entries()) {
      if (!offset && !index) continue;
      if (index && !local?.includes(index) && !whole?.includes(offset + index)) continue;
      let end = index === 0 ? token.index : token.index + position;
      while (end > start && /\s/u.test(cell[end - 1]!)) end--;
      pieces.push(cell.slice(start, end));
      start = end;
    }
    offset += positions.length;
  }
  if (offset) pieces.push(cell.slice(start));
  return pieces;
}

/** Reads whatever is there: rows of different lengths, missing rows, or a block still arriving. */
export function parseGloss(source: string, language: string, mode: GlossMode = "plain"): Gloss {
  const cuts = new Map<string, number[]>();
  const translation: string[] = [];
  const rows: string[] = [];
  let speaker = "";
  for (const line of source.split(/\r?\n/)) {
    const text = line.trim();
    if (text.startsWith("=")) translation.push(text.slice(1).trim());
    else if (text.startsWith("@")) speaker = text.slice(1).trim() || speaker;
    else if (mode === "hidden" && /^\+(?!\d)/.test(text)) {
      for (const entry of cells(text.slice(1).trim())) addCuts(cuts, entry);
    } else if (text && !UNKNOWN_MARKER.test(text)) rows.push(text);
  }
  const [words, ipa, meanings] = [cells(rows[0]), cells(rows[1]), cells(rows[2])];
  const count = Math.max(words.length, ipa.length, meanings.length);
  return {
    speaker,
    sentence: joinWords(words.filter(Boolean), language),
    ipa: joinIpa(ipa),
    translation: translation.filter(Boolean).join(" "),
    words: Array.from({ length: count }, (_, index) => ({
      word: words[index] ?? "",
      pieces: mode === "hidden" ? piecesOf((words[index] ?? "").normalize("NFC"), cuts) : [],
      ipa: ipa[index] ?? "",
      meaning: meanings[index] ?? "",
    })).filter((entry) => entry.word || entry.ipa || entry.meaning),
  };
}
