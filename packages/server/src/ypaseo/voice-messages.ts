// YPaseo fork: see YPASEO.md (voice messages). A recording travels as audio with the words that
// were understood. A model that hears gets the audio alone; any other gets the words.
import { readFile, writeFile } from "node:fs/promises";
import type { UploadedAudio } from "@getpaseo/protocol/messages";
import { textWithVoice, transcriptBlock } from "@getpaseo/protocol/ypaseo/voice-text";
import { formatAgentMessage, parseAgentMessage } from "../server/agent/agent-messages/envelope.js";
import type {
  AgentPromptContentBlock,
  AgentPromptInput,
  AgentTimelineItem,
} from "../server/agent/agent-sdk-types.js";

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
const transcriptPath = (audioPath: string) => `${audioPath}.txt`;

export async function keepTranscript(
  audioPath: string,
  transcript: string | undefined,
): Promise<void> {
  if (transcript) await writeFile(transcriptPath(audioPath), transcript, { mode: 0o600 });
}

export async function withKeptTranscripts(
  item: AgentTimelineItem | null,
): Promise<AgentTimelineItem | null> {
  if (item?.type !== "user_message" || !item.audio) return item;
  const audio = await Promise.all(
    item.audio.map(async (clip) => {
      // None for one that was sent without words, or from another app.
      const transcript =
        clip.path && (await readFile(transcriptPath(clip.path), "utf8").catch(() => ""));
      return transcript ? { ...clip, transcript } : clip;
    }),
  );
  return { ...item, audio };
}
