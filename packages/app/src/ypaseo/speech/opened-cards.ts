// YPaseo fork: see YPASEO.md. Which `hidden` and `quiz` cards the reader opened, on this device. A
// chat row unmounts when it scrolls away, so the cards keep it here. The next message says what was
// opened, so that the agent can tell a line the reader understood from one they looked up. It also
// says which words had no pronunciation (missing-ipa.ts).
import { useCallback, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { splitMermaidFences } from "@/components/markdown/fence/mermaid/segments";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useSessionStore } from "@/stores/session-store";
import { getAssistantReply, type AssistantMessageItem, type StreamItem } from "@/types/stream";
import {
  joinWords,
  parseGloss,
  parseGlossFence,
  type Gloss,
  type GlossFence,
  type GlossMode,
  type GlossWord,
} from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { CLOSED, cardSchema, type CardState } from "./card-state";
import { isExercise, parseExercises } from "@getpaseo/protocol/ypaseo/gloss/exercise";
import { missingIpaLine } from "./missing-ipa";
import type { ExerciseAnswer } from "./word-question-schema";
import { spokenText, spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";

/** The oldest are forgotten, which only closes a card far up in a chat. */
const MAX_CARDS = 400;
const MAX_CHATS = 100;
/** A longer sentence is cut to its first words, which its author knows it by. */
const MAX_WORDS = 7;
const KEPT_WORDS = 6;

export function cardKey(chat: string, reply: string, mode: GlossMode, sentence: string) {
  return JSON.stringify([chat, reply, mode, spokenText(sentence)]);
}

const oldKey = z
  .tuple([z.string(), z.string(), z.enum(["text", "meaning"]), z.string()])
  .rest(z.number().int().nonnegative());

/** Y 14 kept one entry per button. Even a closed button had once been opened. */
function fromParts(parts: Record<string, boolean>) {
  const cards: Record<string, CardState> = {};
  for (const [key, open] of Object.entries(parts)) {
    let raw: unknown;
    try {
      raw = JSON.parse(key);
    } catch {
      continue;
    }
    const parsed = oldKey.safeParse(raw);
    if (!parsed.success) continue;
    const [chat, reply, hides, sentence, index] = parsed.data;
    const id = cardKey(chat, reply, hides === "text" ? "hidden" : "quiz", sentence);
    const card = cards[id] ?? { ...CLOSED, words: {}, everWords: {} };
    if (index === undefined) {
      card.text = card.translation = open;
      card.everText = card.everTranslation = true;
    } else {
      card.words[index] = { pieces: [], meaning: open };
      card.everWords[index] = "meaning";
    }
    cards[id] = card;
  }
  return cards;
}

export const openedSchema = z
  .object({
    parts: z.record(z.string(), z.boolean()).optional(),
    cards: z.record(z.string(), cardSchema).optional(),
    told: z.record(z.string(), z.array(z.string())).catch({}),
  })
  .transform(({ parts, cards, told }) => ({ cards: cards ?? fromParts(parts ?? {}), told }));
type OpenedCards = z.infer<typeof openedSchema>;

export const useOpenedCards = create<OpenedCards>()(
  persist<OpenedCards>(() => ({ cards: {}, told: {} }), {
    name: "ypaseo-opened-cards",
    storage: createValidatedPersistStorage(AsyncStorage, openedSchema),
  }),
);

/** The record with this entry as its newest, and without the oldest ones above `max`. */
function withNewest<T>(record: Record<string, T>, key: string, value: T, max: number) {
  const others = Object.entries(record).filter(([other]) => other !== key);
  return Object.fromEntries([...others, [key, value] as const].slice(-max));
}

/** The same reply on every device and after a reload, unlike the row's own id. */
export function replyIdOf({ messageId, timelineCursor, id }: AssistantMessageItem): string {
  if (messageId) return messageId;
  return timelineCursor ? `${timelineCursor.epoch}:${timelineCursor.anchorSeq}` : id;
}

/** `sentence` is the text to find, or without one the task of an exercise. */
export function useOpenedCard(mode: GlossMode, sentence: string) {
  const { serverId, agentId, replyId } = useAssistantFileLinkEnvironment();
  const inChat = Boolean(serverId && agentId && replyId);
  const chat = serverId && agentId ? buildDraftStoreKey({ serverId, agentId }) : "";
  const key = cardKey(chat, replyId ?? "", mode, sentence);
  const stored = useOpenedCards((state) => state.cards[key]);
  // Outside a chat nobody is told, and nothing is kept across mounts.
  const [local, setLocal] = useState<{ key: string; card: CardState } | null>(null);
  const setCard = useCallback(
    (card: CardState) => {
      if (!inChat) return setLocal({ key, card });
      useOpenedCards.setState(({ cards }) => ({ cards: withNewest(cards, key, card, MAX_CARDS) }));
    },
    [inChat, key],
  );
  const current = local?.key === key ? local.card : null;
  const card = inChat ? stored : current;
  return { card: card ?? CLOSED, setCard, key };
}

interface ReplyCard {
  /** Of an exercise. */
  prompt?: string;
  reply: string;
  mode: GlossMode;
  gloss: Gloss;
  language: string;
}

export const isCommand = (message: string) => message.trimStart().startsWith("/");

/** What the agent wrote since the reader's last message. A command such as `/compact` is none. */
function unansweredReplies(items: readonly StreamItem[]): AssistantMessageItem[] {
  const replies: AssistantMessageItem[] = [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (item.kind === "user_message" && !isCommand(item.text)) break;
    const reply = getAssistantReply(item);
    if (reply) replies.unshift(reply);
  }
  return replies;
}

function cardsOf(reply: AssistantMessageItem): ReplyCard[] {
  return splitMermaidFences(reply.text).flatMap(({ kind, fence, source }): ReplyCard[] => {
    const card: GlossFence | null = kind === "gloss" ? parseGlossFence(fence) : null;
    if (!card) return [];
    const { mode, language } = card;
    const id = replyIdOf(reply);
    if (isExercise(mode)) {
      return parseExercises(source, language, mode).map(({ gloss, prompt }) => ({
        mode,
        language,
        gloss,
        prompt,
        reply: id,
      }));
    }
    const gloss = parseGloss(source, language, mode);
    return gloss.sentence ? [{ ...card, gloss, reply: id }] : [];
  });
}

const keyOf = (chat: string, { reply, mode, gloss, prompt }: ReplyCard) =>
  cardKey(chat, reply, mode, gloss.sentence || prompt || "");

function shortened({ gloss, language }: ReplyCard): string {
  const words = gloss.words.map(({ word }) => word).filter(Boolean);
  if (words.length <= MAX_WORDS) return spokenText(gloss.sentence);
  return `${spokenText(joinWords(words.slice(0, KEPT_WORDS), language))} …`;
}

const quote = (name: string) => `„${name}“`;

/** The parts of a word whose own meanings were opened. */
function partNames({ word, pieces, pieceMeanings = [] }: GlossWord, opened: readonly number[]) {
  const name = quote(spokenWord(word));
  const known = pieceMeanings.flatMap((meaning, place) => (meaning ? [place] : []));
  const seen = known.filter((place) => opened.includes(place));
  if (known.length > 1 && seen.length === known.length) return [`the parts of ${name}`];
  return seen.map((place) => `${quote(spokenWord(pieces[place]!))} in ${name}`);
}

/** The help that the reader took on exercises they had not sent yet. */
function helpUsed(cards: readonly ReplyCard[], chat: string, states: OpenedCards["cards"]) {
  const spoken = namesOfHelp(
    cards.filter(({ mode }) => mode === "speak"),
    chat,
    states,
  );
  const written = namesOfHelp(
    cards.filter(({ mode }) => mode !== "speak"),
    chat,
    states,
  );
  return [written && `while writing: ${written}`, spoken && `before speaking: ${spoken}`]
    .filter(Boolean)
    .join("; ");
}

function namesOfHelp(cards: readonly ReplyCard[], chat: string, states: OpenedCards["cards"]) {
  const names = new Set<string>();
  for (const card of cards) {
    const state = states[keyOf(chat, card)];
    if (!state || state.sent) continue;
    if (state.everText) names.add(`all of ${quote(card.prompt ?? "")}`);
    else {
      if (state.everTranslation) names.add(quote(card.prompt ?? ""));
      card.gloss.words.forEach(({ word }, index) => {
        if (state.everWords[index]) names.add(quote(spokenWord(word)));
      });
    }
  }
  return [...names].join(", ");
}

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
function openedLine(cards: readonly ReplyCard[], chat: string, states: OpenedCards["cards"]) {
  if (cards.length === 0) return "";
  const entries = cards.map((card) => ({ ...card, state: states[keyOf(chat, card)] ?? CLOSED }));
  const all = entries.every(({ state, gloss }) => gloss.translation && state.everTranslation);
  const meanings = new Set<string>();
  const parts = new Set<string>();
  const text = new Set<string>();
  for (const card of entries) {
    const { state, gloss, mode } = card;
    if (state.everTranslation && gloss.translation) {
      if (!all) meanings.add(shortened(card));
    } else if (mode === "hidden" && state.everText) text.add(shortened(card));
    gloss.words.forEach((entry, index) => {
      const word = spokenWord(entry.word);
      const seen = state.everWords[index];
      const names = partNames(entry, state.everPieces?.[index] ?? []);
      for (const name of names) parts.add(name);
      if (seen === "meaning") meanings.add(word);
      else if (seen && !names.length && !state.everText && mode === "hidden") text.add(word);
    });
  }
  for (const name of meanings) text.delete(name);
  const named = [
    ...(all ? [`all ${cards.length}`] : []),
    ...Array.from(meanings, quote),
    ...parts,
  ].join(", ");
  const only = text.size ? `only the text of ${Array.from(text, quote).join(", ")}` : "";
  return [named, only].filter(Boolean).join("; ");
}

export interface OpenedReport {
  lines: string[];
  /** The answers in the order of their cards. */
  answers: ExerciseAnswer[];
  /** The message was not sent, so the next one tells it. */
  takeBack: () => void;
}

/**
 * What the reader opened of the cards that the message about to be sent answers, and which of their
 * words had no pronunciation, unless an earlier message told it. Also the exercises it answers, which
 * from then on count as sent. A command has no room for any of it (submit.ts leaves it to the next
 * message).
 */
export function takeOpenedReport(
  { serverId, agentId }: { serverId: string; agentId: string },
  written: readonly ExerciseAnswer[],
): OpenedReport {
  const session = useSessionStore.getState().sessions[serverId];
  const items = [
    ...(session?.agentStreamTail.get(agentId) ?? []),
    ...(session?.agentStreamHead.get(agentId) ?? []),
  ];
  const chat = buildDraftStoreKey({ serverId, agentId });
  const { cards: states, told } = useOpenedCards.getState();
  // The message that told it may still wait in a queue, and then it is not in the chat yet.
  const before = told[chat] ?? [];
  const unanswered = new Set(unansweredReplies(items));
  const answered = new Set(written.map(({ card }) => card));
  // An answer may belong to a reply further up.
  const all = items.flatMap((item) => {
    const reply = getAssistantReply(item);
    if (!reply || (!unanswered.has(reply) && !answered.size)) return [];
    const fresh = unanswered.has(reply) && !before.includes(replyIdOf(reply));
    return cardsOf(reply).filter((card) => fresh || answered.has(keyOf(chat, card)));
  });
  const cards = all.filter(({ mode }) => mode === "hidden" || mode === "quiz");
  const exercises = all.filter(({ prompt }) => prompt !== undefined);
  const places = new Map(exercises.map((card, index) => [keyOf(chat, card), index]));
  const answers = [...written].sort(
    (a, b) => (places.get(a.card) ?? -1) - (places.get(b.card) ?? -1),
  );
  const help = helpUsed(exercises, chat, states);
  const opened = [openedLine(cards, chat, states), help].filter(Boolean).join("; ");
  const isAsked = cards.length > 0 || answers.length > 0;
  const setSent = (sent: (answer: ExerciseAnswer) => Pick<CardState, "sent" | "said">) =>
    useOpenedCards.setState((state) => {
      let next = state.cards;
      for (const answer of answers) {
        const card = next[answer.card] ?? CLOSED;
        next = withNewest(next, answer.card, { ...card, ...sent(answer) }, MAX_CARDS);
      }
      return { cards: next };
    });
  const setTold = (replies: string[]) =>
    useOpenedCards.setState((state) => ({
      told: withNewest(state.told, chat, replies, MAX_CHATS),
    }));
  const now = new Set(all.map(({ reply }) => reply).filter((reply) => !before.includes(reply)));
  if (now.size > 0) setTold([...before, ...now].slice(-MAX_CHATS));
  setSent(({ answers: boxes, recording }) => ({
    sent: boxes,
    said: recording && { id: recording.id, seconds: recording.seconds },
  }));
  const { cards: sent } = useOpenedCards.getState();
  const lines = [
    opened || isAsked ? `Opened: ${opened || "nothing"}` : null,
    missingIpaLine(all, serverId, (card) => sent[keyOf(chat, card)] ?? CLOSED),
  ];
  return {
    lines: lines.filter((line) => line !== null),
    answers,
    takeBack: () => {
      setTold((useOpenedCards.getState().told[chat] ?? []).filter((id) => !now.has(id)));
      setSent(() => ({ sent: undefined, said: undefined }));
    },
  };
}
