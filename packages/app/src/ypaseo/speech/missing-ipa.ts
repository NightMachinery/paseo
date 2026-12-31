// YPaseo fork: see YPASEO.md. What the host's program is asked about a card (checked-ipa.ts), and the
// words for which neither it nor the agent has a pronunciation. The next message names those that the
// reader saw, so that the agent can add what is missing and learns which words need it.
import { queryClient } from "@/data/query-client";
import type { Gloss, GlossMode } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import type { CheckedIpa, CheckIpaRequest } from "@getpaseo/protocol/ypaseo/speech";
import type { CardState } from "./card-state";

/** A program that knows hardly any word does not fill the message. */
const MAX_NAMES = 20;
const COVERING: ReadonlySet<GlossMode> = new Set(["hidden", "write", "blank"]);

/** What each word is cut into, if any is. */
function partsOf({ words }: Gloss): string[][] | undefined {
  if (words.every(({ pieces }) => pieces.length < 2)) return undefined;
  return words.map(({ pieces }) => (pieces.length > 1 ? pieces : []));
}

export function questionOf(gloss: Gloss, language: string): CheckIpaRequest {
  // As written: the program then knows which pronunciations stand at their word.
  const cells = gloss.words.map((word) => word.written ?? word);
  return {
    language,
    words: cells.map(({ word }) => word),
    ipa: cells.map(({ ipa }) => ipa),
    pieces: partsOf(gloss),
  };
}

/** By content, so that a card is asked about once, wherever and however often it is shown. */
export function answerKey(serverId: string, { language, words, ipa, pieces }: CheckIpaRequest) {
  return ["ypaseo", "checked-ipa", serverId, language, words, ipa, pieces];
}

/** The places of the words without a pronunciation. */
export function gapsIn({ words }: Gloss, { ipa }: CheckedIpa): number[] {
  if (!ipa) return [];
  return words.flatMap((word, index) =>
    word.ipa || ipa[index] || !spokenWord(word.word) ? [] : [index],
  );
}

interface ShownCard {
  mode: GlossMode;
  language: string;
  gloss: Gloss;
}

/** The program was asked only about cards that were on screen since the app was opened. */
function knownGaps({ gloss, language }: ShownCard, serverId: string): number[] {
  const key = answerKey(serverId, questionOf(gloss, language));
  const answer = queryClient.getQueryData<CheckedIpa>(key);
  return answer ? gapsIn(gloss, answer) : [];
}

/** The reader reads the message too, so it does not give away what is still covered. */
function isUncovered(mode: GlossMode, state: CardState, word: number): boolean {
  if (!COVERING.has(mode) || state.everText || state.sent) return true;
  return state.everWords[word] !== undefined;
}

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
export function missingIpaLine<T extends ShownCard>(
  cards: readonly T[],
  serverId: string,
  stateOf: (card: T) => CardState,
): string | null {
  const names = cards.flatMap((card) =>
    knownGaps(card, serverId)
      .filter((word) => isUncovered(card.mode, stateOf(card), word))
      .map((word) => `„${spokenWord(card.gloss.words[word]!.word)}“`),
  );
  const listed = Array.from(new Set(names)).slice(0, MAX_NAMES);
  return listed.length > 0 ? `No IPA: ${listed.join(", ")}` : null;
}
