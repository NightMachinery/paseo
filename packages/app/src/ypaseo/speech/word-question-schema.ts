// YPaseo fork: see YPASEO.md. What the cards of a chat add to its draft. Apart from
// word-question.ts and exercise-answer.ts, which read the drafts this is stored in.
import { z } from "zod";

export const WordQuestionSchema = z.strictObject({
  kind: z.literal("word_question"),
  text: z.string(),
  /** Where the text stood; null for a `say:` link, whose text stands alone. */
  sentence: z.string().nullable(),
  /** The text is a card's whole sentence, to be explained by its grammar. */
  grammar: z.literal(true).optional(),
});
export type WordQuestion = z.infer<typeof WordQuestionSchema>;

export const ExerciseAnswerSchema = z.strictObject({
  kind: z.literal("exercise_answer"),
  /** The card (opened-cards.ts). */
  card: z.string(),
  prompt: z.string(),
  /** One per box. */
  answers: z.array(z.string()),
});
export type ExerciseAnswer = z.infer<typeof ExerciseAnswerSchema>;

const isKind = (value: unknown, kind: string) =>
  typeof value === "object" && value !== null && "kind" in value && value.kind === kind;

export const isWordQuestion = (value: unknown): value is WordQuestion =>
  isKind(value, "word_question");
export const isExerciseAnswer = (value: unknown): value is ExerciseAnswer =>
  isKind(value, "exercise_answer");
/** Sent as text, not as a file. */
export const isCardMark = (value: unknown): value is WordQuestion | ExerciseAnswer =>
  isWordQuestion(value) || isExerciseAnswer(value);
