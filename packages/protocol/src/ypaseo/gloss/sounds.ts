// YPaseo fork: see YPASEO.md. What can be heard on a word card. The host makes these sounds as soon
// as the card is written, and a device asks for the same ones, so both take them from here.
import type { SoundText } from "../speech.js";
import { isExercise, parseExercises } from "./exercise.js";
import { parseGloss, type Gloss, type GlossFence } from "./gloss.js";
import { spokenText, spokenWord } from "./spoken-text.js";

export interface Hearable {
  text: string;
  language: string;
  /** Those with a button of their own. */
  words?: readonly string[];
}

export const hearableOf = (gloss: Gloss, language: string): Hearable => ({
  text: spokenText(gloss.sentence),
  language,
  words: gloss.words.map(({ word }) => spokenWord(word)),
});

export function hearablesOfCard(source: string, { language, mode }: GlossFence): Hearable[] {
  const glosses = isExercise(mode)
    ? parseExercises(source, language, mode).map(({ gloss }) => gloss)
    : [parseGloss(source, language, mode)];
  return glosses.map((gloss) => hearableOf(gloss, language));
}

const isSentence = (text: string) => /\S\s+\S/.test(text);

/**
 * In the order they are wanted: everything slowly, as the main buttons play it, then the sentences
 * at natural speed. A single word at natural speed is rarely asked for, so only a press makes it.
 */
export function soundsOf(hearables: readonly Hearable[]): SoundText[] {
  const slow = hearables.flatMap(({ text, language, words = [] }) =>
    [text, ...words].map((spoken) => ({ text: spoken, language, speed: "slow" as const })),
  );
  const natural = hearables
    .filter(({ text }) => isSentence(text))
    .map(({ text, language }) => ({ text, language, speed: "natural" as const }));
  const seen = new Set<string>();
  return [...slow, ...natural].filter(({ text, language, speed }) => {
    const key = JSON.stringify([text, language, speed]);
    if (!text || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
