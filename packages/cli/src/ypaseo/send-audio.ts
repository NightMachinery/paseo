// YPaseo fork: see YPASEO.md (voice messages). `paseo send --audio`. Every refusal here comes before
// the message goes out, so a caller that sees one of these codes can send something else instead.
import { readFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import type { CommandError } from "../output/index.js";
import { hearsAudio } from "./hears-audio.js";

const MAX_BYTES = 25 * 1024 * 1024;
/** What Codex reads; the only provider that takes audio so far. */
const MIME_TYPES: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
};

export interface Recording {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  transcript?: string;
  durationMs?: number;
}

const refusal = (code: string, message: string): CommandError => ({
  code,
  message,
  details: "Nothing was sent.",
});

/** Null for anything but plain samples with their length. */
export function wavDurationMs(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let perSecond = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === "fmt " && at + 20 <= bytes.length) perSecond = view.getUint32(at + 16, true);
    if (tag(at) === "data") {
      // A recorder that streams its output does not know the size yet.
      const samples = Math.min(size, bytes.length - at - 8);
      return perSecond ? Math.round((samples / perSecond) * 1000) : null;
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

async function readRecording(path: string, text: string | undefined): Promise<Recording> {
  const fileName = basename(path);
  const mimeType = MIME_TYPES[extname(path).toLowerCase()];
  if (!mimeType)
    throw refusal("AUDIO_BAD_FORMAT", `${fileName} is not WAV, MP3, M4A, WebM or Ogg audio`);
  let bytes: Uint8Array;
  try {
    bytes = await readFile(resolve(path));
  } catch (error) {
    throw refusal("AUDIO_READ_ERROR", `Failed to read ${path}: ${messageOf(error)}`);
  }
  if (!bytes.length) throw refusal("AUDIO_BAD_FORMAT", `${fileName} is empty`);
  if (bytes.length > MAX_BYTES) throw refusal("AUDIO_TOO_LARGE", `${fileName} is over 25 MB`);
  const durationMs = wavDurationMs(bytes);
  return {
    fileName,
    mimeType,
    bytes,
    ...(text?.trim() ? { transcript: text.trim() } : {}),
    ...(durationMs ? { durationMs } : {}),
  };
}

export async function readRecordings(
  paths: readonly string[] = [],
  texts: readonly string[] = [],
): Promise<Recording[]> {
  if (texts.length > paths.length)
    throw refusal("AUDIO_TEXT_WITHOUT_AUDIO", "Each --audio-text needs its own --audio");
  return Promise.all(paths.map((path, index) => readRecording(path, texts[index])));
}

type Client = Pick<
  DaemonClient,
  "fetchAgent" | "getLastServerInfoMessage" | "getProvidersSnapshot" | "uploadFile"
>;

/** A recording without words can only go to a model that hears it. */
async function checkThatItArrives(
  client: Client,
  agentId: string,
  recordings: readonly Recording[],
): Promise<void> {
  const features = client.getLastServerInfoMessage()?.features;
  const unsupported = (why: string) => refusal("AUDIO_UNSUPPORTED", why);
  if (!features?.audioAttachments) throw unsupported("This host does not take recordings");
  if (features.audioTranscripts && recordings.every(({ transcript }) => transcript)) return;
  const found = await client.fetchAgent({ agentId });
  if (!found) throw refusal("AGENT_NOT_FOUND", `Agent not found: ${agentId}`);
  if (!(await hearsAudio(client, found.agent)))
    throw unsupported("This agent's model does not hear recordings");
}

export async function uploadRecordings(
  client: Client,
  agentId: string,
  recordings: readonly Recording[],
): Promise<UploadedFileAttachment[]> {
  if (!recordings.length) return [];
  await checkThatItArrives(client, agentId, recordings);
  const attachments: UploadedFileAttachment[] = [];
  for (const { transcript, durationMs, ...upload } of recordings) {
    const { file, error } = await client.uploadFile(upload).catch((failure: unknown) => ({
      file: null,
      error: messageOf(failure),
    }));
    if (!file)
      throw refusal("AUDIO_UPLOAD_FAILED", `Failed to upload ${upload.fileName}: ${error}`);
    attachments.push({
      ...file,
      role: "audio",
      ...(transcript ? { transcript } : {}),
      ...(durationMs ? { durationMs } : {}),
    });
  }
  return attachments;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
