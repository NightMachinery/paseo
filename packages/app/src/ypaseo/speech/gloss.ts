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
// `gloss-de-hidden` shows only the play buttons until the reader asks for the text, and
// `gloss-de-quiz` keeps back the translation and the meanings. The fence is one word because the Markdown engine hands over only the first word of a fence line.
import { isLanguageTag } from "./say-link";

const FENCE_PATTERN = /^gloss-(.+?)(?:-(hidden|quiz))?$/i;
const NOTHING = "-";
/** Languages written without spaces between words. */
const UNSPACED = new Set(["ja", "km", "lo", "my", "th", "yue", "zh"]);

/** What waits for the reader: nothing, the whole text, or only what it means. */
export type GlossHides = "nothing" | "text" | "meaning";

export interface GlossFence {
  language: string;
  hides: GlossHides;
}

export interface GlossWord {
  word: string;
  ipa: string;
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
  if (mode === "hidden") return { language, hides: "text" };
  return { language, hides: mode === "quiz" ? "meaning" : "nothing" };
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
export function withIpa(gloss: Gloss, ipa: readonly string[]): Gloss {
  const words = gloss.words.map((word, index) => ({ ...word, ipa: ipa[index] || word.ipa }));
  return { ...gloss, words, ipa: joinIpa(words.map((word) => word.ipa)) };
}

/** Reads whatever is there: rows of different lengths, missing rows, or a block still arriving. */
export function parseGloss(source: string, language: string): Gloss {
  const translation: string[] = [];
  const rows: string[] = [];
  let speaker = "";
  for (const line of source.split(/\r?\n/)) {
    const text = line.trim();
    if (text.startsWith("=")) translation.push(text.slice(1).trim());
    else if (text.startsWith("@")) speaker = text.slice(1).trim() || speaker;
    else if (text && !UNKNOWN_MARKER.test(text)) rows.push(text);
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
      ipa: ipa[index] ?? "",
      meaning: meanings[index] ?? "",
    })).filter((entry) => entry.word || entry.ipa || entry.meaning),
  };
}
