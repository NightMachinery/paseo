// YPaseo fork: see YPASEO.md. The card can be practised again without taking back its report.
import { z } from "zod";
import type { Gloss, GlossMode } from "@getpaseo/protocol/ypaseo/gloss/gloss";

/** The places of the open pieces of a word. Until Y 23 it was their number, from the first on. */
const openPieces = z.union([
  z.array(z.number().int().nonnegative()),
  z
    .number()
    .int()
    .nonnegative()
    .transform((count) => Array.from({ length: count }, (_, place) => place)),
]);

export const cardSchema = z.object({
  text: z.boolean(),
  translation: z.boolean(),
  words: z.record(
    z.string(),
    z.object({
      pieces: openPieces,
      meaning: z.boolean(),
      /** The places of the pieces whose own meaning is open. */
      pieceMeanings: z.array(z.number().int().nonnegative()).optional(),
    }),
  ),
  everText: z.boolean(),
  everTranslation: z.boolean(),
  everWords: z.record(z.string(), z.enum(["text", "meaning"])),
  /** For each word, the pieces whose own meaning was open. */
  everPieces: z.record(z.string(), z.array(z.number().int().nonnegative())).optional(),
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

/** The first piece of a word that is still covered, or -1. */
export function nextPiece(card: CardState, gloss: Gloss, word: number): number {
  if (card.text) return -1;
  const open = card.words[word]?.pieces ?? [];
  return gloss.words[word]!.pieces.findIndex((_, place) => !open.includes(place));
}

export function nextWord(card: CardState, gloss: Gloss): number {
  return gloss.words.findIndex((_, word) => nextPiece(card, gloss, word) !== -1);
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

type SeenWord = CardState["words"][string];
const UNSEEN: SeenWord = { pieces: [], meaning: false };

const withWord = (card: CardState, word: number, seen: SeenWord): CardState => ({
  ...card,
  words: { ...card.words, [word]: seen },
});

function withPiece(card: CardState, gloss: Gloss, word: number, piece: number): CardState {
  const seen = card.words[word] ?? UNSEEN;
  const updated = {
    ...withWord(card, word, { ...seen, pieces: [...seen.pieces, piece] }),
    everWords: { ...card.everWords, [word]: card.everWords[word] ?? ("text" as const) },
  };
  return nextWord(updated, gloss) === -1 ? { ...updated, text: true, everText: true } : updated;
}

function withMeaning(card: CardState, gloss: Gloss, word: number): CardState {
  const seen = card.words[word] ?? UNSEEN;
  if (!gloss.words[word]!.meaning || seen.meaning) return card;
  return {
    ...withWord(card, word, { ...seen, meaning: true }),
    everWords: { ...card.everWords, [word]: "meaning" },
  };
}

function withPieceMeaning(card: CardState, word: number, piece: number): CardState {
  const seen = card.words[word] ?? UNSEEN;
  const known = seen.pieceMeanings ?? [];
  const ever = card.everPieces?.[word] ?? [];
  return {
    ...withWord(card, word, { ...seen, pieceMeanings: [...known, piece] }),
    everPieces: {
      ...card.everPieces,
      [word]: ever.includes(piece) ? ever : [...ever, piece],
    },
  };
}

/** Its text first, piece by piece. Then its meaning, which a piece may have too. */
function uncoverWord(card: CardState, gloss: Gloss, word: number, piece?: number): CardState {
  const { pieceMeanings } = gloss.words[word]!;
  const next = nextPiece(card, gloss, word);
  const place = piece ?? next;
  const isRead = next === -1 || Boolean(card.words[word]?.pieces.includes(place));
  if (!isRead) return withPiece(card, gloss, word, place);
  if (!pieceMeanings) return next === -1 ? withMeaning(card, gloss, word) : card;
  const isKnown = !pieceMeanings[place] || card.words[word]?.pieceMeanings?.includes(place);
  return isKnown ? card : withPieceMeaning(card, word, place);
}

export function uncover(
  card: CardState,
  gloss: Gloss,
  action: number | "text" | "translate" | "cover" | "hide",
  /** Which piece of the word, if not the first one covered, or its meaning as a whole. */
  piece?: number | "whole",
): CardState {
  if (action === "hide") return { ...card, text: false, translation: false, words: {} };
  if (action === "translate") return { ...card, translation: true, everTranslation: true };
  if (action === "cover") return { ...card, translation: false };
  if (action === "text") return { ...card, text: true, everText: true };
  return piece === "whole"
    ? withMeaning(card, gloss, action)
    : uncoverWord(card, gloss, action, piece);
}
