// YPaseo fork: see YPASEO.md. What the reader said on exercise cards, kept on this device so that
// they can compare it with the voice of the card. The oldest recordings make room for new ones.
import { Buffer } from "buffer";
import { createDictationRecordingBackend } from "@/dictation/recordings/backend";
import {
  createDictationRecordingStore,
  type DictationRecordingStore,
} from "@/dictation/recordings/store";
import { pcm16WavHeader } from "@/utils/pcm16-wav";

const RATE = 16_000;
/** As stored: two bytes a sample, as base64. */
const BYTES_PER_MS = ((RATE * 2) / 1000) * (4 / 3);
const MAX_BYTES = 20_000_000;

/** The recordings that no longer fit, given the newest first. */
export function beyondLimit(recordings: readonly { id: string; durationMs: number }[]): string[] {
  let bytes = 0;
  return recordings.flatMap(({ id, durationMs }) => {
    bytes += durationMs * BYTES_PER_MS;
    return bytes > MAX_BYTES ? [id] : [];
  });
}

/** The microphone's samples as a file that a model and a player can read. */
export function wavOf(segments: readonly string[]): Uint8Array {
  const samples = segments.map((segment) => Buffer.from(segment, "base64"));
  const size = samples.reduce((sum, { length }) => sum + length, 0);
  return Uint8Array.from(Buffer.concat([pcm16WavHeader(size, RATE), ...samples]));
}

let opened: DictationRecordingStore | null = null;
const store = () =>
  (opened ??= createDictationRecordingStore(
    createDictationRecordingBackend({ databaseName: "ypaseo-said" }),
    { maxRecordings: 500 },
  ));

export async function keepSaid(id: string, segments: string[]): Promise<void> {
  await store().save({ id, createdAt: Date.now(), segments });
  for (const old of beyondLimit(await store().list())) await store().remove(old);
}

export const forgetSaid = (id: string): Promise<void> => store().remove(id);

/** Null for one that had to make room. */
export async function loadSaid(id: string): Promise<Uint8Array | null> {
  const segments = await store().loadSegments(id);
  return segments ? wavOf(segments) : null;
}
