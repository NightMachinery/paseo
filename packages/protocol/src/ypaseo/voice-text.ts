// YPaseo fork: see YPASEO.md (voice messages). A recording carries what was said in it, for the
// reader and for a model that cannot hear.

import type { AgentAttachment, UploadedFileAttachment } from "../messages.js";

interface Voice {
  transcript?: string;
}

/**
 * What a person said and wrote in a message: its text, then the words of its recordings. A message
 * to a model that cannot hear has them in its text already.
 */
export function textWithVoice(text: string, voices: readonly Voice[] | undefined): string {
  const said = (voices ?? []).flatMap(({ transcript }) =>
    transcript && !text.includes(transcriptBlock(transcript)) ? transcript.trim() || [] : [],
  );
  return [text.trim(), ...said].filter(Boolean).join("\n\n");
}

/** The words of a recording as a block of text that says where they come from. */
export function transcriptBlock(transcript: string): string {
  const longest = Math.max(2, ...(transcript.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}speech-to-text\n${transcript}\n${fence}`;
}

/** The recordings among a message's attachments. */
export const voiceOf = (
  attachments: readonly AgentAttachment[] | undefined,
): UploadedFileAttachment[] =>
  (attachments ?? []).flatMap((attachment) =>
    attachment.type === "uploaded_file" && attachment.role === "audio" ? [attachment] : [],
  );

/** What a new message says, for a title or a name: its text and the words of its recordings. */
export const saidInMessage = (
  text: string | undefined,
  attachments: readonly AgentAttachment[] | undefined,
): string => textWithVoice(text ?? "", voiceOf(attachments));
