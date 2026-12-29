// YPaseo fork: see YPASEO.md. What the reader marked in a chat to ask about: a word held on a card,
// a held `say:` link, or the grammar of a card's sentence. A mark belongs to that chat's draft,
// among its attachments, and is sent as a line of text at the end of the message (submit.ts), so
// that every provider understands it.
import { useCallback, useMemo } from "react";
import * as Haptics from "expo-haptics";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { isNative } from "@/constants/platform";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import type { WordQuestion } from "./word-question-schema";

const NONE: readonly { kind: string }[] = [];

export const isWordQuestion = (value: unknown): value is WordQuestion =>
  typeof value === "object" && value !== null && "kind" in value && value.kind === "word_question";

const isSame = (a: WordQuestion, b: WordQuestion) =>
  a.text === b.text && a.sentence === b.sentence && a.grammar === b.grammar;

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
export function wordQuestionLine({ text, sentence, grammar }: WordQuestion): string {
  if (grammar) return `Please explain the grammar of „${text}“`;
  const place = sentence && sentence !== text ? ` in „${sentence}“` : "";
  return `Please explain „${text}“${place}`;
}

type DraftState = ReturnType<typeof useDraftStore.getState>;

function attachmentsOf(state: DraftState, draftKey: string | null) {
  const record = draftKey ? state.drafts[draftKey] : undefined;
  return record?.lifecycle === "active" ? (record.input.attachments ?? NONE) : NONE;
}

/** The draft of the chat this is shown in; null outside a chat. */
function useChatDraftKey(): string | null {
  const { serverId, agentId } = useAssistantFileLinkEnvironment();
  return serverId && agentId ? buildDraftStoreKey({ serverId, agentId }) : null;
}

function useToggleQuestion(): (question: WordQuestion) => void {
  const draftKey = useChatDraftKey();
  return useCallback(
    (question) => {
      if (!draftKey || !question.text) return;
      useDraftStore.getState().updateDraftInput({
        draftKey,
        update: (draft) => {
          const others = draft.attachments.filter(
            (attachment) => !(isWordQuestion(attachment) && isSame(attachment, question)),
          );
          const marked = others.length < draft.attachments.length;
          return { ...draft, attachments: marked ? others : [...others, question] };
        },
      });
      if (isNative) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }
    },
    [draftKey],
  );
}

/** Marks a text, or takes the mark back. */
export function useToggleWordQuestion(): (text: string, sentence: string | null) => void {
  const toggle = useToggleQuestion();
  return useCallback(
    (text, sentence) => toggle({ kind: "word_question", text, sentence }),
    [toggle],
  );
}

/** Whether the next message asks for the grammar of this sentence; null outside a chat. */
export function useGrammarQuestion(sentence: string): [asked: boolean | null, toggle: () => void] {
  const draftKey = useChatDraftKey();
  const question = useMemo<WordQuestion>(
    () => ({ kind: "word_question", text: sentence, sentence: null, grammar: true }),
    [sentence],
  );
  const asked = useDraftStore((state) =>
    attachmentsOf(state, draftKey).some(
      (other) => isWordQuestion(other) && isSame(other, question),
    ),
  );
  const toggle = useToggleQuestion();
  return [draftKey ? asked : null, useCallback(() => toggle(question), [toggle, question])];
}

/** `readText` may read the page, as in useSpokenSpeed. */
export function useIsAsked(readText: () => string, sentence: string | null): boolean {
  const draftKey = useChatDraftKey();
  return useDraftStore((state) => {
    const attachments = attachmentsOf(state, draftKey);
    if (!attachments.some(isWordQuestion)) return false;
    const question: WordQuestion = { kind: "word_question", text: readText(), sentence };
    return attachments.some((other) => isWordQuestion(other) && isSame(other, question));
  });
}

/** The chat's attachments while `needed`; compare with {@link isAskedAlone}. */
export function useAskedIn(needed: boolean) {
  const draftKey = useChatDraftKey();
  return useDraftStore((state) => attachmentsOf(state, needed ? draftKey : null));
}

export function isAskedAlone(attachments: readonly unknown[], text: string): boolean {
  return attachments.some(
    (other) =>
      isWordQuestion(other) && isSame(other, { kind: "word_question", text, sentence: null }),
  );
}
