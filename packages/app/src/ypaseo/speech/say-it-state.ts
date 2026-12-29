// YPaseo fork: see YPASEO.md. What happens to a recording after the microphone stops. It lives
// outside the card, whose row unmounts when it scrolls away.
import { create } from "zustand";
import { uploadFileAttachments } from "@/composer/actions";
import { isAudiblePeak, pcm16PeakFromBase64 } from "@/dictation/pcm-level";
import { pcmDurationMs } from "@/dictation/recordings/store";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { generateMessageId } from "@/types/stream";
import { forgetSaid, keepSaid, loadSaid } from "./said-store";
import type { Recording } from "./word-question-schema";

export type Said = Pick<Recording, "id" | "seconds">;

interface SayItState {
  /** The card whose recording runs. There is one microphone, so another card takes it over. */
  recording: string | null;
  /** The card whose recording was given up, so that nothing of it is kept. */
  givenUp: string | null;
  /** On their way to the host, by card. A failed one waits to be sent again. */
  uploads: Record<string, { said: Said; failed: boolean }>;
}

export const useSayIt = create<SayItState>(() => ({
  recording: null,
  givenUp: null,
  uploads: {},
}));

export const startSaying = (card: string) => useSayIt.setState({ recording: card, givenUp: null });

/** Only if it is still this card's turn. */
export const stopSaying = (card: string) =>
  useSayIt.setState(({ recording }) => (recording === card ? { recording: null } : {}));

/** False when nothing is being recorded. */
export function giveUpSaying(): boolean {
  const { recording } = useSayIt.getState();
  if (recording) useSayIt.setState({ recording: null, givenUp: recording });
  return recording !== null;
}

const setUpload = (card: string, upload: SayItState["uploads"][string] | null) =>
  useSayIt.setState(({ uploads }) => {
    const { [card]: _, ...others } = uploads;
    return { uploads: upload ? { ...others, [card]: upload } : others };
  });

export interface Sayer {
  card: string;
  prompt: string;
  serverId: string;
  /** Puts the recording into the draft. */
  say: (recording: Recording) => void;
}

const MAX_NAME = 40;

/** The file shows in the sent message, so it is called what was said. */
function fileName(prompt: string): string {
  const name = prompt
    .replace(/[^\p{L}\p{N} ,'’-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${Array.from(name).slice(0, MAX_NAME).join("").trim() || "recording"}.wav`;
}

export async function uploadSaid({ card, prompt, serverId, say }: Sayer, said: Said) {
  setUpload(card, { said, failed: false });
  try {
    const client = getHostRuntimeStore().getClient(serverId);
    const bytes = await loadSaid(said.id);
    if (!client || !bytes) throw new Error("The host or the recording is not there");
    const [uploaded] = await uploadFileAttachments({
      client,
      files: [{ fileName: fileName(prompt), mimeType: "audio/wav", readBytes: async () => bytes }],
      role: "audio",
    });
    say({ ...said, file: uploaded!.attachment });
    setUpload(card, null);
  } catch (error) {
    console.warn("[SayIt] The host did not get a recording", error);
    setUpload(card, { said, failed: true });
  }
}

export function dropUpload(card: string): void {
  const upload = useSayIt.getState().uploads[card];
  setUpload(card, null);
  if (upload) void forgetSaid(upload.said.id).catch(() => {});
}

/** False when nothing was heard, and then nothing is kept. */
export async function finishSaying(sayer: Sayer, segments: string[]): Promise<boolean> {
  if (!segments.some((segment) => isAudiblePeak(pcm16PeakFromBase64(segment)))) return false;
  const said = { id: generateMessageId(), seconds: pcmDurationMs(segments) / 1000 };
  setUpload(sayer.card, { said, failed: false });
  await keepSaid(said.id, segments);
  await uploadSaid(sayer, said);
  return true;
}
