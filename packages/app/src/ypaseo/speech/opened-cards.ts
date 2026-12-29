// YPaseo fork: see YPASEO.md. Which `hidden` and `quiz` cards the reader opened, on this device. A
// chat row unmounts when it scrolls away, so the cards keep it here. The next message says what was
// opened, so that the agent can tell a line the reader understood from one they looked up.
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
} from "./gloss";
import { CLOSED, cardSchema, type CardState } from "./card-state";
import { spokenText, spokenWord } from "./say-link";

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
      card.words[index] = { pieces: 0, meaning: open };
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

interface TestCard {
  reply: string;
  mode: GlossMode;
  gloss: Gloss;
  language: string;
}

const isCommand = (message: string) => message.trimStart().startsWith("/");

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

/** The cards of a reply that keep something back. */
function testCards(reply: AssistantMessageItem): TestCard[] {
  return splitMermaidFences(reply.text).flatMap(({ kind, fence, source }) => {
    const card: GlossFence | null = kind === "gloss" ? parseGlossFence(fence) : null;
    if (!card || (card.mode !== "hidden" && card.mode !== "quiz")) return [];
    const gloss = parseGloss(source, card.language, card.mode);
    return gloss.sentence ? [{ ...card, gloss, reply: replyIdOf(reply) }] : [];
  });
}

function shortened({ gloss, language }: TestCard): string {
  const words = gloss.words.map(({ word }) => word).filter(Boolean);
  if (words.length <= MAX_WORDS) return spokenText(gloss.sentence);
  return `${spokenText(joinWords(words.slice(0, KEPT_WORDS), language))} …`;
}

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
function openedLine(cards: readonly TestCard[], chat: string, states: OpenedCards["cards"]) {
  const entries = cards.map((card) => ({
    ...card,
    state: states[cardKey(chat, card.reply, card.mode, card.gloss.sentence)] ?? CLOSED,
  }));
  const all = entries.every(({ state, gloss }) => gloss.translation && state.everTranslation);
  const meanings = new Set<string>();
  const text = new Set<string>();
  for (const card of entries) {
    const { state, gloss, mode } = card;
    if (state.everTranslation && gloss.translation) {
      if (!all) meanings.add(shortened(card));
    } else if (mode === "hidden" && state.everText) text.add(shortened(card));
    gloss.words.forEach(({ word }, index) => {
      const seen = state.everWords[index];
      if (seen === "meaning") meanings.add(spokenWord(word));
      else if (seen && !state.everText && mode === "hidden") text.add(spokenWord(word));
    });
  }
  for (const name of meanings) text.delete(name);
  const quote = (name: string) => `„${name}“`;
  const named = [...(all ? [`all ${cards.length}`] : []), ...Array.from(meanings, quote)].join(
    ", ",
  );
  const only = text.size ? `only the text of ${Array.from(text, quote).join(", ")}` : "";
  return `Opened: ${[named, only].filter(Boolean).join("; ") || "nothing"}`;
}

export interface OpenedReport {
  line: string;
  /** The message was not sent, so the next one tells it. */
  takeBack: () => void;
}

/**
 * What the reader opened of the cards that the message about to be sent answers; null without such
 * cards, or when an earlier message told it. A command has no room for it and leaves it to the next.
 */
export function takeOpenedReport(
  { serverId, agentId }: { serverId: string; agentId: string },
  message: string,
): OpenedReport | null {
  if (isCommand(message)) return null;
  const session = useSessionStore.getState().sessions[serverId];
  const items = [
    ...(session?.agentStreamTail.get(agentId) ?? []),
    ...(session?.agentStreamHead.get(agentId) ?? []),
  ];
  const chat = buildDraftStoreKey({ serverId, agentId });
  const { cards: states, told } = useOpenedCards.getState();
  // The message that told it may still wait in a queue, and then it is not in the chat yet.
  const before = told[chat] ?? [];
  const cards = unansweredReplies(items)
    .filter((reply) => !before.includes(replyIdOf(reply)))
    .flatMap(testCards);
  if (cards.length === 0) return null;
  const setTold = (replies: string[]) =>
    useOpenedCards.setState((state) => ({
      told: withNewest(state.told, chat, replies, MAX_CHATS),
    }));
  const now = new Set(cards.map(({ reply }) => reply));
  setTold([...before, ...now].slice(-MAX_CHATS));
  return {
    line: openedLine(cards, chat, states),
    takeBack: () =>
      setTold((useOpenedCards.getState().told[chat] ?? []).filter((id) => !now.has(id))),
  };
}
