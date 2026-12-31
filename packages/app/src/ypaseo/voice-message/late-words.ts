// YPaseo fork: see YPASEO.md (voice messages). A recording goes out as soon as it ends, and is
// transcribed afterwards. Its words are kept here for the pills on this device, and on the host for
// everything else. A device that did not record it asks the host for them.
import { Buffer } from "buffer";
import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AgentAttachment, UploadedFileAttachment } from "@getpaseo/protocol/messages";
import { voiceWordsPath } from "@getpaseo/protocol/ypaseo/voice-words";
import { readVoice } from "./voice-file";

/** By the id of the upload. Empty when nothing was understood, or nothing came. */
type Words = Readonly<Record<string, string>>;
const heard = createStore<Words>(() => ({}));
const learn = (id: string, words: string) => heard.setState({ [id]: words });

/** Being transcribed here, or asked for. */
const awaited = new Set<string>();

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Recording = Pick<UploadedFileAttachment, "id" | "path">;

const SAVES_AFTER_MS = [0, 2_000, 10_000, 30_000];

/** Shows the words when they are there, and gives them to the host. */
export async function keepLateWords(
  client: Pick<DaemonClient, "saveVoiceWords">,
  { id, path }: Recording,
  words: Promise<string>,
): Promise<void> {
  awaited.add(id);
  const text = (await words).trim();
  learn(id, text);
  let problem: unknown;
  for (const wait of SAVES_AFTER_MS) {
    await after(wait);
    try {
      return await client.saveVoiceWords({ path, words: text });
    } catch (error) {
      problem = error;
    }
  }
  console.error("[voice] The host did not take the words of a recording", problem);
}

const ASKS_AFTER_MS = [0, 2_000, 3_000, 5_000, 10_000, 20_000, 40_000, 60_000];

async function askForWords(client: Pick<DaemonClient, "readFile">, { id, path }: Recording) {
  if (awaited.has(id)) return;
  awaited.add(id);
  for (const wait of ASKS_AFTER_MS) {
    await after(wait);
    try {
      const file = await readVoice(client, { path: voiceWordsPath(path), mimeType: "text/plain" });
      return learn(id, Buffer.from(file.bytes).toString("utf8"));
    } catch {
      // Not written yet.
    }
  }
  learn(id, "");
}

const isAwaited = (attachment: AgentAttachment): attachment is UploadedFileAttachment =>
  attachment.type === "uploaded_file" && attachment.wordsLater === true && !attachment.transcript;

/** The attachments with the words that are known by now. */
export function withWords<A extends AgentAttachment>(
  attachments: readonly A[],
  words: Words = heard.getState(),
): A[] {
  return attachments.map((attachment) => {
    if (!isAwaited(attachment)) return attachment;
    const transcript = words[attachment.id];
    if (transcript === undefined) return attachment;
    const { wordsLater: _, ...settled } = attachment;
    return (transcript ? { ...settled, transcript } : settled) as A;
  });
}

const NONE: Words = {};

/** The words that came late, and those that still come. */
export function useLateWords(
  client: Pick<DaemonClient, "readFile"> | null | undefined,
  attachments: readonly AgentAttachment[],
): Words {
  const waits = attachments.some(isAwaited);
  useEffect(() => {
    if (!client || !waits) return;
    for (const attachment of attachments)
      if (isAwaited(attachment)) void askForWords(client, attachment);
  }, [attachments, client, waits]);
  return useStore(heard, (state) => (waits ? state : NONE));
}

/** The same as {@link withWords}, and again when more of them arrive. */
export function useWithWords<A extends AgentAttachment>(
  client: Pick<DaemonClient, "readFile"> | null | undefined,
  attachments: A[],
): A[] {
  const words = useLateWords(client, attachments);
  return useMemo(
    () => (words === NONE ? attachments : withWords(attachments, words)),
    [attachments, words],
  );
}
