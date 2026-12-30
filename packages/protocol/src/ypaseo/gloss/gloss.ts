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
// Or without the second line, and `Morgen /ˈmɔʁɡn̩/!` in the first for a word that needs it.
// `Haus·tür` in the first line cuts a word into parts, and `house·door = front door` below it says
// what each of them means and what the whole does.
// `=` starts the translation and `@` names the speaker. Lines with a marker not known here are
// skipped, so that a later addition does not break the card in this version.
// The Markdown engine hands over only the first word of a fence line.
import { isLanguageTag } from "./spoken-text.js";

/** A last part of 5 to 8 letters names a kind of card, not a variant of the language. */
const FENCE_PATTERN = /^gloss-(.+?)(?:-(quiz|open|[a-z]{5,8}))?$/i;
const MODES = ["plain", "open", "quiz", "hidden", "write", "blank", "order", "speak"] as const;
const NOTHING = "-";
/** Languages written without spaces between words. */
const UNSPACED = new Set(["ja", "km", "lo", "my", "th", "yue", "zh"]);
/** Languages with `·` as a letter: `col·lega`. */
const DOTTED = new Set(["ca"]);

/** `write`, `blank`, `order` and `speak` are exercises (exercise.ts): the reader answers them. */
export type GlossMode = (typeof MODES)[number];

export interface GlossFence {
  language: string;
  mode: GlossMode;
}

export interface GlossWord {
  word: string;
  /** What the word is cut into. Empty on a card that does not show it. */
  pieces: string[];
  ipa: string;
  /** The cells as they stand in the block, where the pronunciation is behind its word. */
  written?: { word: string; ipa: string };
  /** The pronunciation of each piece, where the host's program knows them. */
  pieceIpa?: string[];
  meaning: string;
  /** The meaning of each piece, empty for one without. Missing when the block gives none. */
  pieceMeanings?: string[];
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

const isIn = (languages: ReadonlySet<string>, language: string) =>
  languages.has(language.split("-")[0]!.toLowerCase());

/** The words as one line of text. */
export function joinWords(words: readonly string[], language: string): string {
  return words.join(isIn(UNSPACED, language) ? "" : " ");
}

const joinIpa = (ipa: readonly string[]) => ipa.filter(Boolean).join(" ");

function unlessNothing(cell: string): string {
  const text = cell.trim();
  return text === NOTHING ? "" : text;
}

function cells(line: string | undefined): string[] {
  if (!line) return [];
  return line.replace(/^\|/, "").replace(/\|$/, "").split("|").map(unlessNothing);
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

/** `3 · 4` is text. */
const CUT = /(?<=\S)[·‧](?=\S)/gu;
const ARRIVING_CUT = /(?<=\S)[·‧]$/u;

/** Where the cuts written into a word stand: after how many letters, and at which character. */
function cutsIn(cell: string): Map<number, number> {
  const places = new Map<number, number>();
  let end = 0;
  for (const part of cell.split(CUT).slice(0, -1)) {
    end += part.length;
    const before = cell.replace(CUT, "").slice(0, end);
    places.set(before.match(/[\p{L}\p{N}]/gu)?.length ?? 0, end);
  }
  return places;
}

/** Only cut the original spelling. A space goes with the following word, a hyphen with the preceding one. */
function piecesOf(
  cell: string,
  cuts: Map<string, number[]>,
  written: ReadonlyMap<number, number>,
): string[] {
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
      const place = index ? written.get(offset + index) : undefined;
      const isCut =
        place !== undefined || local?.includes(index) || whole?.includes(offset + index);
      if (index && !isCut) continue;
      let end = index === 0 ? token.index : (place ?? token.index + position);
      while (end > start && /\s/u.test(cell[end - 1]!)) end--;
      pieces.push(cell.slice(start, end));
      start = end;
    }
    offset += positions.length;
  }
  if (offset) pieces.push(cell.slice(start));
  return pieces;
}

/** Behind a word and a space. `und/oder`, `km/h` and `1 / 2 / 3` are text. */
const OWN_IPA = /(?<=\S)\s+\/([^\s/](?:[^/]*[^\s/])?)\/(?![\p{L}\p{N}])/gu;
const ARRIVING_IPA = /(?<=\S)\s+\/(?:[^\s/][^/]*)?$/u;

/** A cell of the first row, `Petersen /ˈpeːtɐzn̩/.`, as the word and the pronunciation behind it. */
function wordOf(cell: string): { word: string; ipa: string } {
  const own = Array.from(cell.matchAll(OWN_IPA), (match) => match[1]!);
  return { word: cell.replace(OWN_IPA, ""), ipa: joinIpa(own) };
}

/** `house·door = front door`. With another number of parts than the word has, only the whole counts. */
function meaningOf(cell: string, count: number): Pick<GlossWord, "meaning" | "pieceMeanings"> {
  const at = cell.indexOf(" = ");
  const parts =
    at < 0
      ? []
      : cell
          .slice(0, at)
          .split(/[·‧]/u)
          .map(unlessNothing);
  if (at < 0 || (parts.length < 2 && count < 2)) return { meaning: cell };
  const meaning = unlessNothing(cell.slice(at + 3));
  const fits = count > 1 && parts.length === count && parts.some(Boolean);
  return fits ? { meaning, pieceMeanings: parts } : { meaning };
}

interface Rows {
  words: string[];
  ipa: string[];
  meanings: string[];
}

/** Three rows have the pronunciation in the middle. Of two, the second has the meanings. */
function rowsOf(rows: readonly string[], isArriving: boolean): Rows {
  const first = isArriving ? rows[0]?.replace(ARRIVING_IPA, "").replace(ARRIVING_CUT, "") : rows[0];
  const second = cells(rows[1]);
  const hasIpaRow = rows.length > 2 || !second.some(Boolean);
  return {
    words: cells(first),
    ipa: hasIpaRow ? second : [],
    meanings: hasIpaRow ? cells(rows[2]) : second,
  };
}

/** The exercises ask for whole words. On the other cards, only a word written with a cut has parts. */
function shownPieces(mode: GlossMode, pieces: string[], isCut: boolean): string[] {
  if (mode === "hidden") return pieces;
  return isCut && (mode === "plain" || mode === "quiz" || mode === "open") ? pieces : [];
}

function wordFrom(
  cell: { word: string; ipa: string },
  meaningCell: string,
  mode: GlossMode,
  cuts: Map<string, number[]>,
  isDotted: boolean,
): GlossWord {
  const own = wordOf(cell.word);
  const whole = (text: string) => (isDotted ? text : text.replace(CUT, ""));
  const normal = own.word.normalize("NFC");
  const inWord = isDotted ? new Map<number, number>() : cutsIn(normal);
  const pieces = piecesOf(whole(normal), cuts, inWord);
  const { meaning, pieceMeanings } = meaningOf(meaningCell, pieces.length);
  const shown = shownPieces(mode, pieces, inWord.size > 0 || pieceMeanings !== undefined);
  return {
    word: whole(own.word),
    pieces: shown,
    ipa: own.ipa || cell.ipa,
    ...(own.ipa ? { written: { word: whole(cell.word), ipa: cell.ipa } } : {}),
    meaning,
    ...(pieceMeanings && shown.length ? { pieceMeanings } : {}),
  };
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
  const isArriving = rows.length === 1 && translation.length === 0;
  const { words: written, ipa, meanings } = rowsOf(rows, isArriving);
  const count = Math.max(written.length, ipa.length, meanings.length);
  const isDotted = isIn(DOTTED, language);
  const words = Array.from({ length: count }, (_, index) => {
    const cell = { word: written[index] ?? "", ipa: ipa[index] ?? "" };
    return wordFrom(cell, meanings[index] ?? "", mode, cuts, isDotted);
  }).filter((entry) => entry.word || entry.ipa || entry.meaning);
  return {
    speaker,
    sentence: joinWords(words.map(({ word }) => word).filter(Boolean), language),
    ipa: joinIpa(words.map((entry) => entry.ipa)),
    translation: translation.filter(Boolean).join(" "),
    words,
  };
}
