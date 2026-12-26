// YPaseo fork: see YPASEO.md. Words the reader marked in a chat to ask about: held on a card, or on
// a `say:` link. A mark belongs to that chat's draft, among its attachments, and is sent as a line
// of text at the end of the message (submit.ts), so that every provider understands it.
import { useCallback } from "react";
import * as Haptics from "expo-haptics";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { isNative } from "@/constants/platform";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import type { WordQuestion } from "./word-question-schema";

const NONE: readonly { kind: string }[] = [];

export const isWordQuestion = (value: unknown): value is WordQuestion =>
  typeof value === "object" && value !== null && "kind" in value && value.kind === "word_question";

const isSame = (a: WordQuestion, b: WordQuestion) => a.text === b.text && a.sentence === b.sentence;

/** The agent's guide may quote this wording (docs/ypaseo-speech.md), so keep both the same. */
export function wordQuestionLine({ text, sentence }: WordQuestion): string {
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

/** Marks a text, or takes the mark back. */
export function useToggleWordQuestion(): (text: string, sentence: string | null) => void {
  const draftKey = useChatDraftKey();
  return useCallback(
    (text, sentence) => {
      if (!draftKey || !text) return;
      const question: WordQuestion = { kind: "word_question", text, sentence };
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
    (other) => isWordQuestion(other) && other.text === text && other.sentence === null,
  );
}
