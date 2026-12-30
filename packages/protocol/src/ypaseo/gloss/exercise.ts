// YPaseo fork: see YPASEO.md. Cards on which the reader writes the sentence. They are gloss blocks
// turned around: the text to find is in them, as one good answer, and stays covered.
//
//   gloss-de-write   the `=` line is shown, and the reader writes the sentence
//   gloss-de-order   the same, with its words to pick from, out of order
//   gloss-de-blank   the sentence is shown, with a box for each `[part]` in brackets
//   gloss-de-speak   the sentence is shown, and the reader says it (say-it.tsx)
//
// A block can hold several sentences, with an empty line between them.
import { parseGloss, type Gloss, type GlossMode, type GlossWord } from "./gloss.js";
import { spokenWord } from "./spoken-text.js";

const EXERCISES = ["write", "blank", "order", "speak"] as const;
export type ExerciseMode = (typeof EXERCISES)[number];

export const isExercise = (mode: GlossMode): mode is ExerciseMode =>
  EXERCISES.some((exercise) => exercise === mode);

/** A word of a sentence with a box in it: `ein[en]` is `ein`, a box, and nothing after it. */
export interface Blank {
  word: number;
  before: string;
  after: string;
}

export interface Exercise {
  gloss: Gloss;
  /** What the reader sees and the agent gets back with the answer. */
  prompt: string;
  /** One per box within the sentence; empty when the reader writes all of it. */
  blanks: Blank[];
}

const BLANK = /\[([^[\]]*)\]/u;
const GAP = "___";

const withoutBrackets = (text: string) => text.replace(/\[([^[\]]*)\]/gu, "$1");

const withoutBoxes = ({ written, ...entry }: GlossWord): GlossWord => ({
  ...entry,
  word: withoutBrackets(entry.word),
  ...(written ? { written: { ...written, word: withoutBrackets(written.word) } } : {}),
});

interface Sentence {
  lines: string[];
  words: boolean;
  translation: boolean;
  /** The kind of its last line. */
  last: "words" | "translation" | "other" | null;
}

const emptySentence = (): Sentence => ({
  lines: [],
  words: false,
  translation: false,
  last: null,
});

function kindOf(line: string): "words" | "translation" | "other" {
  if (line.startsWith("=")) return "translation";
  return /^[@+#%~&*^!<>](?!\d)/.test(line) ? "other" : "words";
}

/**
 * The lines of each sentence. An empty line sets them apart, but one that is missing or stands
 * within a sentence does no harm: a line that a complete sentence already has starts the next one.
 */
function sentencesOf(source: string): string[] {
  const sentences = [emptySentence()];
  let afterGap = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      afterGap = true;
      continue;
    }
    const kind = kindOf(line);
    let current = sentences.at(-1)!;
    const complete = current.words && current.translation;
    const again = kind !== "other" && kind !== current.last;
    const another = kind === "translation" && current.translation;
    if ((complete && (afterGap || again)) || (afterGap && another)) {
      current = emptySentence();
      sentences.push(current);
    }
    current.lines.push(line);
    if (kind !== "other") current[kind] = true;
    current.last = kind === "other" ? (current.last ?? kind) : kind;
    afterGap = false;
  }
  // A name alone at the end belongs to the sentence above it.
  const last = sentences.at(-1)!;
  if (sentences.length > 1 && !last.words && !last.translation) {
    sentences.pop();
    sentences.at(-1)!.lines.push(...last.lines);
  }
  return sentences.map(({ lines }) => lines.join("\n"));
}

function toExercise(source: string, language: string, mode: ExerciseMode): Exercise {
  const written = parseGloss(source, language, mode);
  if (mode === "speak") return { gloss: written, prompt: written.sentence, blanks: [] };
  if (mode !== "blank") {
    const meanings = written.words.map(({ meaning }) => meaning).filter(Boolean);
    return { gloss: written, prompt: written.translation || meanings.join(" · "), blanks: [] };
  }
  const blanks = written.words.flatMap(({ word }, index) => {
    const match = BLANK.exec(word);
    if (!match) return [];
    const after = withoutBrackets(word.slice(match.index + match[0].length));
    return [{ word: index, before: word.slice(0, match.index), after }];
  });
  return {
    gloss: {
      ...written,
      sentence: withoutBrackets(written.sentence),
      words: written.words.map(withoutBoxes),
    },
    prompt: written.sentence.replace(/\[([^[\]]*)\]/u, GAP).replace(/\[([^[\]]*)\]/gu, GAP),
    blanks,
  };
}

/** Who speaks need only be named once: before the sentences, or after the last one. */
function withSpeakers(exercises: Exercise[]): Exercise[] {
  let speaker = exercises.find(({ gloss }) => gloss.speaker)?.gloss.speaker ?? "";
  for (const { gloss } of exercises) {
    speaker = gloss.speaker || speaker;
    gloss.speaker = speaker;
  }
  return exercises;
}

export function parseExercises(source: string, language: string, mode: ExerciseMode): Exercise[] {
  return withSpeakers(
    sentencesOf(source).map((sentence) => toExercise(sentence, language, mode)),
  ).filter(({ prompt, blanks }) => prompt && (mode !== "blank" || blanks.length > 0));
}

/**
 * The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same.
 * `recording` is the number of the reader's recording among the message's audio files.
 */
export function answerLine(
  { prompt, answers }: { prompt: string; answers: readonly string[] },
  recording?: number,
) {
  const written = answers.map((answer) => answer.replace(/\s+/g, " ").trim() || "…").join(", ");
  if (recording === undefined) return `${answerStart(prompt)}${written}`;
  const spoken = `(spoken, recording ${recording})`;
  const text = answers.some((answer) => answer.trim()) ? `${written} ` : "";
  return `${answerStart(prompt)}${text}${spoken}`;
}

const answerStart = (prompt: string) => `„${prompt}“ → `;

/** What a sent message answered to this prompt, for a device that did not send it. */
export function answerIn(message: string, prompt: string): string | null {
  const start = answerStart(prompt);
  const line = message.split("\n").find((candidate) => candidate.startsWith(start));
  return line ? line.slice(start.length) : null;
}

// --- words to put in order -----------------------------------------------------------------

/** The words without the punctuation around them, which would give the last one away. */
function pickable(gloss: Gloss): string[] {
  return gloss.words.map(({ word }) => spokenWord(word)).filter(Boolean);
}

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 16777619) >>> 0;
  return value;
}

/** The words out of order, in the same way on every device. */
export function shuffledWords(gloss: Gloss): string[] {
  const words = pickable(gloss);
  const shuffled = words
    .map((word, index) => ({ word, at: hash(`${gloss.sentence} ${index} ${word}`) }))
    .sort((a, b) => a.at - b.at)
    .map(({ word }) => word);
  const inOrder = shuffled.every((word, index) => word === words[index]);
  return inOrder ? [...shuffled.slice(1), ...shuffled.slice(0, 1)] : shuffled;
}

interface Token {
  text: string;
  start: number;
  end: number;
}

const bare = (text: string) => spokenWord(text).normalize("NFC").toLowerCase();

function tokensOf(text: string): Token[] {
  return Array.from(text.matchAll(/\S+/gu), (match) => ({
    text: bare(match[0]),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Where each word stands in the written answer; null for one that is not used yet. */
export function usedWords(answer: string, words: readonly string[]) {
  const tokens = tokensOf(answer);
  const taken = new Set<number>();
  return words.map((word) => {
    const parts = word.split(/\s+/u).map(bare);
    const at = tokens.findIndex((_, index) =>
      parts.every((part, offset) => {
        const token = tokens[index + offset];
        return token?.text === part && !taken.has(index + offset);
      }),
    );
    if (at === -1) return null;
    parts.forEach((_, offset) => taken.add(at + offset));
    return { start: tokens[at]!.start, end: tokens[at + parts.length - 1]!.end };
  });
}

/** Puts a word at the end of the answer, or takes it out again. */
export function toggleWord(answer: string, words: readonly string[], index: number): string {
  const place = usedWords(answer, words)[index];
  const parts = place
    ? [answer.slice(0, place.start), answer.slice(place.end)]
    : [answer, words[index]!];
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}
