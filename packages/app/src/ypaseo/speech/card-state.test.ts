import { expect, it } from "vitest";
import { cardSchema, CLOSED, nextPiece, nextWord, uncover } from "./card-state";
import { parseGloss } from "@getpaseo/protocol/ypaseo/gloss/gloss";

const gloss = parseGloss(
  "Die | Haustürklinke\n- | -\nthe | knob\n+ Haus·tür·klinke",
  "de",
  "hidden",
);

it("opens the pieces of a word in any order, and the first covered one by default", () => {
  let card = uncover(CLOSED, gloss, 1, 1);
  expect(card.words[1]).toEqual({ pieces: [1], meaning: false });
  expect(uncover(card, gloss, 1, 1)).toBe(card);
  expect(nextPiece(card, gloss, 1)).toBe(0);
  card = uncover(uncover(card, gloss, 1), gloss, 1);
  expect(card.words[1]?.pieces).toEqual([1, 0, 2]);
  expect(nextPiece(card, gloss, 1)).toBe(-1);
  expect(nextWord(card, gloss)).toBe(0);
  // Then a press on any of them asks for the meaning.
  expect(uncover(card, gloss, 1, 1).words[1]?.meaning).toBe(true);
});

it("opens the text of a piece, then its meaning, and the whole meaning from its own place", () => {
  const door = parseGloss("Haus·tür | zu\nhouse·- = door | shut", "de", "hidden");
  let card = uncover(CLOSED, door, 0, 0);
  expect(card.words[0]).toEqual({ pieces: [0], meaning: false });
  card = uncover(card, door, 0, 0);
  expect(card.words[0]).toEqual({ pieces: [0], meaning: false, pieceMeanings: [0] });
  expect(uncover(card, door, 0, 0)).toBe(card);
  // Next part goes on with the text, and nothing but its own place opens the whole meaning.
  card = uncover(card, door, 0);
  expect(card.words[0]!.pieces).toEqual([0, 1]);
  expect(uncover(card, door, 0)).toBe(card);
  expect(uncover(card, door, 0, 1)).toBe(card);
  expect(uncover(card, door, 0, "whole").words[0]!.meaning).toBe(true);
  expect(uncover(CLOSED, door, 0, "whole").words[0]).toEqual({ pieces: [], meaning: true });
  card = uncover(card, door, 1);
  expect(card).toMatchObject({ text: true, everText: true, everPieces: { 0: [0] } });
  const hidden = uncover(card, door, "hide");
  expect(hidden).toMatchObject({ words: {}, everPieces: { 0: [0] } });
  expect(cardSchema.parse(card)).toEqual(card);
});

it("reads the number of open pieces that apps kept until Y 23", () => {
  const read = (words: object) => cardSchema.parse({ ...CLOSED, words }).words;
  expect(read({ 1: { pieces: 2, meaning: false } })).toEqual({
    1: { pieces: [0, 1], meaning: false },
  });
  expect(read({ 1: { pieces: [2, 0], meaning: true } })).toEqual({
    1: { pieces: [2, 0], meaning: true },
  });
});
