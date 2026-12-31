// YPaseo fork: see YPASEO.md (voice messages). A recording goes out before it is transcribed. Its
// words follow, and the host keeps them beside the file.
import { z } from "zod";

export const saveVoiceWordsRequest = z.object({
  type: z.literal("voice.save_words.request"),
  requestId: z.string(),
  /** Where the host put the uploaded recording. */
  path: z.string(),
  /** Empty when nothing was understood. */
  words: z.string(),
});
export const saveVoiceWordsResponse = z.object({
  type: z.literal("voice.save_words.response"),
  payload: z.object({ requestId: z.string(), error: z.string().nullable() }),
});

/** The file with the words of a recording. It does not exist while they are being written. */
export const voiceWordsPath = (recordingPath: string): string => `${recordingPath}.txt`;
