import { z } from "zod";

/** Asks the host to read `text` aloud into a sound file. Nothing is played on the host. */
export const synthesizeRequest = z.object({
  type: z.literal("speech.synthesize_text.request"),
  requestId: z.string(),
  text: z.string(),
  /** BCP-47 tag. */
  language: z.string(),
  speed: z.enum(["slow", "natural"]),
  /** Nobody is waiting for it yet, so requests without this go first. */
  background: z.boolean().optional(),
});
export const synthesizeResponse = z.object({
  type: z.literal("speech.synthesize_text.response"),
  payload: z.object({
    requestId: z.string(),
    /** Base64. Null when the host has no voice for the language. */
    audio: z.string().nullable(),
    mimeType: z.string().nullable(),
  }),
});
export type SynthesizeSpeechRequest = Omit<z.infer<typeof synthesizeRequest>, "type" | "requestId">;
export type SynthesizedSpeech = Omit<z.infer<typeof synthesizeResponse>["payload"], "requestId">;
