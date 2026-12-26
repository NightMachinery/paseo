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
  type GlossHides,
} from "./gloss";
import { spokenText, spokenWord } from "./say-link";

/** The oldest are forgotten, which only closes a card far up in a chat. */
const MAX_PARTS = 400;
const MAX_CHATS = 100;
/** A longer sentence is cut to its first words, which its author knows it by. */
const MAX_WORDS = 7;
const KEPT_WORDS = 6;

const schema = z.object({
  /** Every part that was opened, by {@link partKey}; false once it is closed again. */
  parts: z.record(z.string(), z.boolean()).catch({}),
  /** By chat, the replies whose cards a message already told about. */
  told: z.record(z.string(), z.array(z.string())).catch({}),
});
type OpenedCards = z.infer<typeof schema>;

export const useOpenedCards = create<OpenedCards>()(
  persist<OpenedCards>(() => ({ parts: {}, told: {} }), {
    name: "ypaseo-opened-cards",
    storage: createValidatedPersistStorage(AsyncStorage, schema),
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

interface CardPart {
  hides: GlossHides;
  /** As spoken. */
  sentence: string;
  /** The place of a single word in the sentence; without it, the whole card. */
  word?: number;
}

const partKey = (chat: string, reply: string, { hides, sentence, word }: CardPart) =>
  JSON.stringify([chat, reply, hides, sentence, ...(word === undefined ? [] : [word])]);

/** Whether a part of a card is open, and the way to open or close it. */
export function useOpenedPart({
  hides,
  sentence,
  word,
}: CardPart): [boolean, (o: boolean) => void] {
  const { serverId, agentId, replyId } = useAssistantFileLinkEnvironment();
  const key =
    serverId && agentId && replyId
      ? partKey(buildDraftStoreKey({ serverId, agentId }), replyId, { hides, sentence, word })
      : null;
  const stored = useOpenedCards((state) => (key ? state.parts[key] === true : false));
  // Outside a chat nobody is told, and nothing is kept.
  const [local, setLocal] = useState(false);
  const setOpen = useCallback(
    (open: boolean) => {
      if (!key) return setLocal(open);
      useOpenedCards.setState(({ parts }) => ({ parts: withNewest(parts, key, open, MAX_PARTS) }));
    },
    [key],
  );
  return [key ? stored : local, setOpen];
}

interface TestCard {
  reply: string;
  hides: GlossHides;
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
    if (!card || card.hides === "nothing") return [];
    const gloss = parseGloss(source, card.language);
    return gloss.sentence ? [{ ...card, gloss, reply: replyIdOf(reply) }] : [];
  });
}

function shortened({ gloss, language }: TestCard): string {
  const words = gloss.words.map(({ word }) => word).filter(Boolean);
  if (words.length <= MAX_WORDS) return spokenText(gloss.sentence);
  return `${spokenText(joinWords(words.slice(0, KEPT_WORDS), language))} …`;
}

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
function openedLine(
  cards: readonly TestCard[],
  wasOpened: (part: TestCard, word?: number) => boolean,
) {
  if (cards.every((card) => wasOpened(card))) return `Opened: all ${cards.length}`;
  const names = cards.flatMap((card) =>
    wasOpened(card)
      ? [shortened(card)]
      : card.gloss.words.flatMap(({ word }, index) =>
          wasOpened(card, index) ? [spokenWord(word)] : [],
        ),
  );
  return `Opened: ${[...new Set(names)].map((name) => `„${name}“`).join(", ") || "nothing"}`;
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
  const { parts, told } = useOpenedCards.getState();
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
    line: openedLine(cards, ({ reply, hides, gloss }, word) => {
      const part = { hides, sentence: spokenText(gloss.sentence), word };
      return partKey(chat, reply, part) in parts;
    }),
    takeBack: () =>
      setTold((useOpenedCards.getState().told[chat] ?? []).filter((id) => !now.has(id))),
  };
}
