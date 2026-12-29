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

/**
 * Asks a program on the host to correct the pronunciations a model wrote and to fill in the missing
 * ones. Without words, the answer only says whether the host has one for the language.
 */
export const checkIpaRequest = z.object({
  type: z.literal("speech.check_ipa.request"),
  requestId: z.string(),
  /** BCP-47 tag. */
  language: z.string(),
  words: z.array(z.string()),
  /** One for each word; empty where the model wrote none. */
  ipa: z.array(z.string()),
  /** For each word the parts it is cut into, or none for a word in one part. */
  pieces: z.array(z.array(z.string())).optional(),
});
export const checkIpaResponse = z.object({
  type: z.literal("speech.check_ipa.response"),
  payload: z.object({
    requestId: z.string(),
    /** One for each word, empty if unknown. Null when the host has no program for the language. */
    ipa: z.array(z.string()).nullable(),
    /** The pronunciation of each part asked about, or none for a word where they are unknown. */
    pieces: z.array(z.array(z.string())).optional(),
  }),
});
export type CheckIpaRequest = Omit<z.infer<typeof checkIpaRequest>, "type" | "requestId">;

export type CheckedIpa = Omit<z.infer<typeof checkIpaResponse>["payload"], "requestId">;

export type SynthesizeSpeechRequest = Omit<z.infer<typeof synthesizeRequest>, "type" | "requestId">;
export type SynthesizedSpeech = Omit<z.infer<typeof synthesizeResponse>["payload"], "requestId">;
