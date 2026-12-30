// YPaseo fork: see YPASEO.md. What the reader writes on an exercise card. It belongs to the chat's
// draft, among its attachments, so it stays when they leave the chat and goes out with their next
// message (submit.ts), however that message is sent.
import { useCallback, useMemo } from "react";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import type { ComposerAttachment } from "@/attachments/types";
import { useDraftStore } from "@/stores/draft-store";
import { useSessionStore } from "@/stores/session-store";
import { getAssistantReply } from "@/types/stream";
import { answerIn, type Exercise } from "@getpaseo/protocol/ypaseo/gloss/exercise";
import { replyIdOf } from "./opened-cards";
import { isExerciseAnswer, type ExerciseAnswer, type Recording } from "./word-question-schema";
import { attachmentsOf, useChatDraftKey } from "./word-question";

const answerFor = (attachments: readonly unknown[], card: string) =>
  attachments.find(
    (other): other is ExerciseAnswer => isExerciseAnswer(other) && other.card === card,
  );

/** The boxes of one exercise; null outside a chat, where nothing can be sent. */
export function useExerciseAnswer(card: string, { prompt, blanks }: Exercise) {
  const draftKey = useChatDraftKey();
  const answer = useDraftStore((state) => answerFor(attachmentsOf(state, draftKey), card) ?? null);
  const count = Math.max(blanks.length, 1);
  const change = useCallback(
    (update: (boxes: string[], recording: Recording | undefined) => Partial<ExerciseAnswer>) => {
      if (!draftKey) return;
      useDraftStore.getState().updateDraftInput({
        draftKey,
        update: (draft) => {
          const before = answerFor(draft.attachments, card);
          const boxes = Array.from({ length: count }, (_, at) => before?.answers[at] ?? "");
          const { answers = boxes, recording } = update(boxes, before?.recording);
          const next: ExerciseAnswer | null =
            recording || answers.some((box) => box.trim())
              ? {
                  kind: "exercise_answer",
                  card,
                  prompt,
                  answers,
                  ...(recording ? { recording } : {}),
                }
              : null;
          if (!before) {
            return next ? { ...draft, attachments: [...draft.attachments, next] } : draft;
          }
          return {
            ...draft,
            attachments: draft.attachments.flatMap((other) => {
              if (other !== before) return [other];
              return next ? [next] : [];
            }),
          };
        },
      });
    },
    [draftKey, card, prompt, count],
  );
  const write = useCallback(
    (index: number, text: string) =>
      change((boxes, recording) => ({
        answers: boxes.map((box, at) => (at === index ? text : box)),
        recording,
      })),
    [change],
  );
  /** Without a recording it takes the last one back. */
  const say = useCallback(
    (recording?: Recording) => change((answers) => ({ answers, recording })),
    [change],
  );
  return useMemo(
    () =>
      draftKey
        ? {
            answers: answer?.answers ?? null,
            recording: answer?.recording ?? null,
            write,
            say,
          }
        : null,
    [draftKey, answer, write, say],
  );
}

/** What the empty text box says while the next message takes answers along. */
export function answersPlaceholder(attachments: readonly ComposerAttachment[]): string | null {
  const count = attachments.filter(isExerciseAnswer).length;
  if (count === 0) return null;
  return count === 1 ? "Send your answer" : `Send your ${count} answers`;
}

/**
 * What the chat says was answered, for a device that did not send it. It reads the chat once per
 * card: this device knows its own answers without it.
 */
export function useAnswerInChat(prompt: string): string | null {
  const { serverId, agentId, replyId } = useAssistantFileLinkEnvironment();
  return useMemo(() => {
    const session = serverId ? useSessionStore.getState().sessions[serverId] : undefined;
    if (!session || !agentId || !replyId) return null;
    const items = [
      ...(session.agentStreamTail.get(agentId) ?? []),
      ...(session.agentStreamHead.get(agentId) ?? []),
    ];
    const at = items.findLastIndex((item) => {
      const reply = getAssistantReply(item);
      return reply !== null && replyIdOf(reply) === replyId;
    });
    if (at === -1) return null;
    for (const item of items.slice(at + 1)) {
      const answer = item.kind === "user_message" ? answerIn(item.text, prompt) : null;
      if (answer !== null) return answer;
    }
    return null;
  }, [serverId, agentId, replyId, prompt]);
}
