// YPaseo fork: see YPASEO.md. The card can be practised again without taking back its report.
import { z } from "zod";
import type { Gloss, GlossMode } from "./gloss";

export const cardSchema = z.object({
  text: z.boolean(),
  translation: z.boolean(),
  words: z.record(
    z.string(),
    z.object({ pieces: z.number().int().nonnegative(), meaning: z.boolean() }),
  ),
  everText: z.boolean(),
  everTranslation: z.boolean(),
  everWords: z.record(z.string(), z.enum(["text", "meaning"])),
  /** An exercise: its word boxes are shown, and what the reader sent as the answer. */
  help: z.boolean().optional(),
  sent: z.array(z.string()).optional(),
  /** Also of an exercise: the recording that went with it (said-store.ts). */
  said: z.object({ id: z.string(), seconds: z.number() }).optional(),
});
export type CardState = z.infer<typeof cardSchema>;
export const CLOSED: CardState = {
  text: false,
  translation: false,
  words: {},
  everText: false,
  everTranslation: false,
  everWords: {},
};

export function nextWord(card: CardState, gloss: Gloss) {
  return card.text
    ? -1
    : gloss.words.findIndex(({ pieces }, i) => pieces.length > (card.words[i]?.pieces ?? 0));
}

/** What the button of a listening card does. On the others each part opens where it stands. */
export function mainAction(
  card: CardState,
  gloss: Gloss,
  mode: GlossMode,
): "next" | "translate" | "hide" | null {
  if (mode !== "hidden") return null;
  if (nextWord(card, gloss) !== -1) return "next";
  if (gloss.translation && !card.translation) return "translate";
  return "hide";
}

export function uncover(
  card: CardState,
  gloss: Gloss,
  action: number | "text" | "translate" | "cover" | "hide",
): CardState {
  if (action === "hide") return { ...card, text: false, translation: false, words: {} };
  if (action === "translate") return { ...card, translation: true, everTranslation: true };
  if (action === "cover") return { ...card, translation: false };
  if (action === "text") return { ...card, text: true, everText: true };
  const word = gloss.words[action]!;
  const pieces = card.words[action]?.pieces ?? 0;
  const complete = card.text || pieces >= word.pieces.length;
  if (complete && (!word.meaning || card.words[action]?.meaning)) return card;
  const updated: CardState = {
    ...card,
    words: {
      ...card.words,
      [action]: { pieces: complete ? word.pieces.length : pieces + 1, meaning: complete },
    },
    everWords: {
      ...card.everWords,
      [action]: complete ? "meaning" : (card.everWords[action] ?? "text"),
    },
  };
  if (!complete && nextWord(updated, gloss) === -1)
    return { ...updated, text: true, everText: true };
  return updated;
}
