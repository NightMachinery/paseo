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
  /** The chat it stands in. Its next cards get their sounds before anybody asks. */
  agentId: z.string().optional(),
});
export const synthesizeResponse = z.object({
  type: z.literal("speech.synthesize_text.response"),
  payload: z.object({
    requestId: z.string(),
    /** Base64. Null when the host has no voice for the language. */
    audio: z.string().nullable(),
    mimeType: z.string().nullable(),
    /** Which voice spoke: see {@link getSoundsResponse}. */
    voice: z.string().optional(),
  }),
});

const soundText = z.object({
  text: z.string(),
  /** BCP-47 tag. */
  language: z.string(),
  speed: z.enum(["slow", "natural"]),
});

/** How many texts one request may hold. */
export const MAX_SOUNDS = 300;

/**
 * Asks for the sounds of a chat before anybody presses them. The host makes the missing ones and
 * answers as soon as it has some of them; the device asks again for the rest.
 */
export const getSoundsRequest = z.object({
  type: z.literal("speech.get_sounds.request"),
  requestId: z.string(),
  agentId: z.string().optional(),
  /** What the device lacks. */
  sounds: z.array(soundText).max(MAX_SOUNDS),
  /** The languages whose voice the device wants to know. */
  languages: z.array(z.string()).max(20),
});
export const getSoundsResponse = z.object({
  type: z.literal("speech.get_sounds.response"),
  payload: z.object({
    requestId: z.string(),
    /**
     * An opaque name for the voice of each language, null without one. It changes with everything
     * that changes the sound, so what a device keeps under another name is out of date.
     */
    voices: z.array(z.object({ language: z.string(), voice: z.string().nullable() })),
    /** Those that are ready, by their place in the request. */
    sounds: z.array(
      z.object({
        index: z.number().int(),
        /** Base64 of an MPEG-4 sound file. Null when the host cannot make this one. */
        audio: z.string().nullable(),
        voice: z.string().optional(),
      }),
    ),
  }),
});
export type SoundText = z.infer<typeof soundText>;
export type GetSoundsRequest = Omit<z.infer<typeof getSoundsRequest>, "type" | "requestId">;
export type ReadySounds = Omit<z.infer<typeof getSoundsResponse>["payload"], "requestId">;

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
  /** For each word the parts it is cut into, without the `·` between them, or none for a word in one part. */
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
