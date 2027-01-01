// YPaseo fork: see YPASEO.md (old recordings). The recordings among the items a Codex model reads,
// and the same items with the older recordings written out.
import { z } from "zod";
import type { AgentPromptInput } from "../../server/agent/agent-sdk-types.js";

export type RawItem = Record<string, unknown>;

const Part = z.looseObject({ type: z.string() });
const Message = z.looseObject({
  type: z.literal("message"),
  role: z.string(),
  content: z.array(Part),
});
const Kinds = z.looseObject({
  turn_id: z.string().optional(),
  content_item_kinds: z.array(z.string()).optional(),
  content_item_metadata: z.array(z.unknown()).optional(),
});
const META = "internal_chat_message_metadata_passthrough";

const message = (item: RawItem) => Message.safeParse(item).data;
const metadata = (item: RawItem) => Kinds.safeParse(item[META]).data;
const textOf = (part: z.infer<typeof Part> | undefined) =>
  part?.type === "input_text" && typeof part.text === "string" ? part.text : "";

/** Something a person sent. Codex also gives its own setup the user role. */
export function isFromUser(item: RawItem): boolean {
  if (message(item)?.role !== "user") return false;
  const kinds = metadata(item)?.content_item_kinds;
  return !kinds || kinds.some((kind) => kind.startsWith("user."));
}

const WAV_HEADER_BYTES = 44;

/** The length of a recording: exact for plain WAV, as Codex counts it, and an estimate otherwise. */
export function audioSeconds(url: string): number {
  const at = url.indexOf("base64,");
  if (at < 0) return 0;
  const start = at + "base64,".length;
  const bytes = Buffer.byteLength(url.slice(start), "base64");
  const head = Buffer.from(url.slice(start, start + 64), "base64");
  if (head.length >= 32 && head.toString("latin1", 0, 4) === "RIFF") {
    const perSecond = head.readUInt32LE(28);
    if (perSecond > 0) return Math.max(0, bytes - WAV_HEADER_BYTES) / perSecond;
  }
  return bytes / 4000;
}

/** The recordings of a message that is about to go out. */
export function promptSeconds(prompt: AgentPromptInput): number {
  if (typeof prompt === "string") return 0;
  return prompt.reduce(
    (sum, block) => (block.type === "audio" ? sum + audioSeconds(`base64,${block.data}`) : sum),
    0,
  );
}

export interface Recording {
  item: number;
  part: number;
  seconds: number;
  /** The file Codex read it from, which has the words beside it. */
  path: string | null;
}

export function recordingsIn(items: readonly RawItem[]): Recording[] {
  return items.flatMap((item, index) => {
    const content = message(item)?.content ?? [];
    return content.flatMap((part, at) => {
      if (part.type !== "input_audio" || typeof part.audio_url !== "string") return [];
      const path = /^<audio .*\bpath="([^"]+)">$/.exec(textOf(content[at - 1]))?.[1] ?? null;
      return [{ item: index, part: at, seconds: audioSeconds(part.audio_url), path }];
    });
  });
}

/** Where the last turn that somebody started begins. */
function lastTurnStart(items: readonly RawItem[]): number {
  const last = items.findLastIndex(isFromUser);
  if (last < 0) return items.length;
  const turn = metadata(items[last]!)?.turn_id;
  if (turn === undefined) return last;
  return items.findIndex((item) => isFromUser(item) && metadata(item)?.turn_id === turn);
}

/** The recordings to write out: all but the newest `keepSeconds` and those of the last turn. */
export function oldRecordings(items: readonly RawItem[], keepSeconds: number): Recording[] {
  const kept = lastTurnStart(items);
  const recordings = recordingsIn(items);
  let room = keepSeconds;
  let first = recordings.length;
  while (first > 0) {
    const { item, seconds } = recordings[first - 1]!;
    room -= seconds;
    if (item < kept && room < 0) break;
    first -= 1;
  }
  return recordings.slice(0, first);
}

const label = (seconds: number, words: string | null | undefined) =>
  words
    ? `[Transcript of an earlier voice message, which may have mistakes: ${words}]`
    : `[An earlier voice message of ${Math.max(1, Math.round(seconds))} s, without a transcript]`;

/** The items with these recordings written out. `words` holds the text by path. */
export function writeOutRecordings(
  items: readonly RawItem[],
  old: readonly Recording[],
  words: ReadonlyMap<string, string>,
): RawItem[] {
  const firstChanged = old[0]?.item ?? items.length;
  return items.flatMap((item, index) => {
    // Encrypted reasoning belongs to the exact text before it. Codex drops it in the same place
    // when it drops a recording itself.
    if (index > firstChanged && item.type === "reasoning") return [];
    const own = old.filter((recording) => recording.item === index);
    const content = own.length ? message(item)?.content : undefined;
    if (!content) return [item];
    const meta = metadata(item);
    const kinds = meta?.content_item_kinds?.slice();
    const provenance = meta?.content_item_metadata?.slice();
    const parts: Record<string, unknown>[] = content.slice();
    for (const { part, seconds, path } of own.toReversed()) {
      const from = textOf(content[part - 1]).startsWith("<audio ") ? part - 1 : part;
      const to = textOf(content[part + 1]) === "</audio>" ? part + 1 : part;
      const text = label(seconds, path === null ? null : words.get(path));
      parts.splice(from, to - from + 1, { type: "input_text", text });
      kinds?.splice(from, to - from + 1, "user.text");
      provenance?.splice(from, to - from + 1, { provenance: { type: "user" } });
    }
    if (!meta) return [{ ...item, content: parts }];
    const nextMeta = {
      ...meta,
      ...(kinds ? { content_item_kinds: kinds } : {}),
      ...(provenance ? { content_item_metadata: provenance } : {}),
    };
    return [{ ...item, content: parts, [META]: nextMeta }];
  });
}
