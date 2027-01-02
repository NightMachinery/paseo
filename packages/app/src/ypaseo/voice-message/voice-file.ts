// YPaseo fork: see YPASEO.md (voice messages). A dictation as a file for a model that hears.
import { Buffer } from "buffer";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import { uploadFileAttachments } from "@/composer/actions";
import { pcmDurationMs } from "@/dictation/recordings/store";
import { resolveFilePreviewReadTarget } from "@/file-explorer/preview-target";
import type { Sound } from "../speech/host-sounds";
import { wavOf } from "../speech/said-store";

export interface VoiceRecording {
  /** 16 kHz, 16 bit, one channel, as base64. */
  segments: readonly string[];
  /** Missing when it could not be understood. */
  transcript?: string;
  /** Instead of `transcript` while it is still being transcribed. Empty in the end if in vain. */
  words?: Promise<string>;
}

export interface VoiceFile extends Sound {
  fileName: string;
  transcript?: string;
  durationMs?: number;
}

const two = (part: number) => String(part).padStart(2, "0");

/** The time tells recordings apart, in a folder as well. */
function voiceName(at: Date): string {
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join("-");
  return `voice ${day} ${[at.getHours(), at.getMinutes(), at.getSeconds()].map(two).join(".")}.wav`;
}

export function voiceFile({ segments, transcript }: VoiceRecording, at = new Date()): VoiceFile {
  return {
    fileName: voiceName(at),
    mimeType: "audio/wav",
    bytes: wavOf(segments),
    durationMs: pcmDurationMs([...segments]),
    ...(transcript ? { transcript } : {}),
  };
}

export async function uploadVoice(
  client: Pick<DaemonClient, "uploadFile" | "isRelayed">,
  { fileName, mimeType, bytes, transcript, durationMs }: VoiceFile,
  wordsLater = false,
) {
  const readBytes = async () => bytes;
  const [uploaded] = await uploadFileAttachments({
    client,
    files: [{ fileName, mimeType, readBytes }],
    role: "audio",
  });
  return {
    kind: "file" as const,
    attachment: {
      ...uploaded!.attachment,
      ...(transcript ? { transcript } : {}),
      ...(durationMs ? { durationMs } : {}),
      ...(wordsLater ? { wordsLater } : {}),
    },
  };
}

/** The recording of a message, from the host that has it. */
export async function readVoice(
  client: Pick<DaemonClient, "readFile"> | null | undefined,
  { path, mimeType }: Pick<UploadedFileAttachment, "path" | "mimeType">,
): Promise<Sound> {
  const target = path ? resolveFilePreviewReadTarget({ path }) : null;
  if (!client || !target) throw new Error("The host does not have this recording.");
  const { bytes } = await client.readFile(target.cwd, target.path);
  return { bytes, mimeType };
}

export const sameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && Buffer.from(left).equals(Buffer.from(right));
