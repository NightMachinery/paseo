// YPaseo fork: see YPASEO.md. Apart from word-question.ts, which reads the drafts this is stored in.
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
