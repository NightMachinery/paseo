// YPaseo fork: see YPASEO.md. Apart from word-question.ts, which reads the drafts this is stored in.
import { z } from "zod";

export const WordQuestionSchema = z.strictObject({
  kind: z.literal("word_question"),
  text: z.string(),
  /** Where the text stood; null for a `say:` link, whose text stands alone. */
  sentence: z.string().nullable(),
});
export type WordQuestion = z.infer<typeof WordQuestionSchema>;
