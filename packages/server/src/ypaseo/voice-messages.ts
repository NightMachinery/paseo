// YPaseo fork: see YPASEO.md (voice messages). A recording travels as audio with the words that
// were understood. A model that hears gets the audio alone; any other gets the words.
import { readFile, stat, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { getErrorMessage } from "@getpaseo/protocol/error-utils";
import type {
  SessionInboundMessage,
  SessionOutboundMessage,
  UploadedAudio,
} from "@getpaseo/protocol/messages";
import { textWithVoice, transcriptBlock } from "@getpaseo/protocol/ypaseo/voice-text";
import { voiceWordsPath } from "@getpaseo/protocol/ypaseo/voice-words";
import { formatAgentMessage, parseAgentMessage } from "../server/agent/agent-messages/envelope.js";
import type {
  AgentPromptContentBlock,
  AgentPromptInput,
  AgentTimelineItem,
} from "../server/agent/agent-sdk-types.js";
import { materializedAudioPath } from "../server/agent/providers/provider-image-output.js";
import { readUploadedAudioFile } from "../server/file-upload/index.js";

const markedMessage = (block: AgentPromptContentBlock | undefined) =>
  block?.type === "text" && !("mimeType" in block) ? parseAgentMessage(block.text) : null;

/** For a model that cannot hear: the words of each recording in its place. */
export function writeOutVoice(prompt: AgentPromptInput): AgentPromptInput {
  if (!Array.isArray(prompt)) return prompt;
  const blocks: AgentPromptContentBlock[] = [];
  let owner = -1;
  for (const block of prompt) {
    if (block.type !== "audio" || !block.transcript) {
      blocks.push(block);
      if (markedMessage(block)) owner = blocks.length - 1;
      continue;
    }
    const words = transcriptBlock(block.transcript);
    const message = markedMessage(blocks[owner]);
    // A marker ends the message it describes: words after it would belong to nobody.
    if (message) {
      const text = [message.text, words].filter(Boolean).join("\n\n");
      blocks[owner] = { type: "text", text: formatAgentMessage({ ...message, text }) };
    } else blocks.push({ type: "text", text: words });
  }
  return blocks;
}

/** How many recordings follow each marked message of a prompt. */
function voicesPerMessage(prompt: AgentPromptInput): number[] {
  const counts: number[] = [];
  for (const block of Array.isArray(prompt) ? prompt : []) {
    if (markedMessage(block)) counts.push(0);
    else if (block.type === "audio" && counts.length) counts[counts.length - 1]! += 1;
  }
  return counts;
}

/**
 * Messages that shared one prompt each get their own recordings, not all of them. A message shown
 * as a card (from an agent) has no place for a recording, so its words stand in the text.
 */
export function placeVoice(
  items: AgentTimelineItem[],
  prompt: AgentPromptInput,
  audio: readonly UploadedAudio[],
): void {
  if (!audio.length) return;
  const counts = voicesPerMessage(prompt);
  const known =
    counts.length === items.length && counts.reduce((sum, n) => sum + n, 0) === audio.length;
  let from = 0;
  for (const [index, item] of items.entries()) {
    const to = from + (counts[index] ?? 0);
    const own = known ? audio.slice(from, to) : undefined;
    from = to;
    if (item.type === "user_message" && items.length > 1) {
      item.audio =
        own ??
        audio.filter(
          (clip) => !clip.transcript || item.text.includes(transcriptBlock(clip.transcript)),
        );
      if (!item.audio.length) delete item.audio;
    } else if (item.type === "tool_call" && item.detail.type === "plain_text" && own) {
      item.detail = { ...item.detail, text: textWithVoice(item.detail.text ?? "", own) };
    }
  }
}

// Codex remembers a recording by the path of its copy and nothing else, so the words stay beside it.
export async function keepTranscript(
  audioPath: string,
  transcript: string | undefined,
): Promise<void> {
  if (transcript) await writeWords(audioPath, transcript);
}

const writeWords = (audioPath: string, words: string) =>
  writeFile(voiceWordsPath(audioPath), words, { mode: 0o600 });

/** The words kept beside a recording: empty if there are none, null if nothing was kept. */
export const keptWords = (audioPath: string): Promise<string | null> =>
  readFile(voiceWordsPath(audioPath), "utf8").then(
    (words) => words.trim(),
    () => null,
  );

export async function withKeptTranscripts(
  item: AgentTimelineItem | null,
): Promise<AgentTimelineItem | null> {
  if (item?.type !== "user_message" || !item.audio) return item;
  const audio = await Promise.all(
    item.audio.map(async (clip) => {
      // None for one that was sent without words, or from another app.
      const transcript = clip.path && (await keptWords(clip.path));
      return transcript ? { ...clip, transcript } : clip;
    }),
  );
  return { ...item, audio };
}

/** The app stores the words of a recording that was sent, or put in the text box, without them. */
export async function saveVoiceWords(
  { requestId, path, words }: Extract<SessionInboundMessage, { type: "voice.save_words.request" }>,
  paseoHome: string,
): Promise<SessionOutboundMessage> {
  const answer = (error: string | null): SessionOutboundMessage => ({
    type: "voice.save_words.response",
    payload: { requestId, error },
  });
  try {
    const { bytes, resolvedPath } = await readUploadedAudioFile({
      paseoHome,
      uploadedAudio: { id: "", fileName: basename(path), mimeType: DICTATED, size: 0, path },
    });
    await writeWords(resolvedPath, words.trim());
    // A model that got it already reads a copy.
    const copy = await materializedAudioPath(bytes, DICTATED);
    if (await exists(copy)) await keepTranscript(copy, words.trim());
    return answer(null);
  } catch (error) {
    return answer(getErrorMessage(error));
  }
}

/** The app records nothing else. */
const DICTATED = "audio/wav";
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** After this long nobody is still transcribing. The app may have been closed over it. */
const WORDS_COME_WITHIN_MS = 60 * 60_000;

/** A recording that was sent before its words, with the words if they are here by now. */
export async function withLateWords<
  Clip extends { path: string; transcript?: string; wordsLater?: boolean },
>(clip: Clip): Promise<Clip> {
  if (!clip.wordsLater) return clip;
  const { wordsLater: _, ...settled } = clip;
  if (clip.transcript) return settled as Clip;
  const transcript = await keptWords(clip.path);
  if (transcript) return { ...settled, transcript } as Clip;
  if (transcript === "") return settled as Clip;
  const recorded = await stat(clip.path).catch(() => null);
  const mayCome = recorded && Date.now() - recorded.mtimeMs < WORDS_COME_WITHIN_MS;
  return mayCome ? clip : (settled as Clip);
}

/** The rows of a chat with the words that came after their messages. */
export async function rowsWithLateWords<Row extends { item: AgentTimelineItem }>(
  rows: Row[],
): Promise<Row[]> {
  const waits = ({ item }: Row) =>
    item.type === "user_message" && item.audio?.some((clip) => clip.wordsLater);
  if (!rows.some(waits)) return rows;
  return Promise.all(
    rows.map(async (row) => {
      if (!waits(row) || row.item.type !== "user_message") return row;
      const audio = await Promise.all((row.item.audio ?? []).map(withLateWords));
      return { ...row, item: { ...row.item, audio } };
    }),
  );
}
