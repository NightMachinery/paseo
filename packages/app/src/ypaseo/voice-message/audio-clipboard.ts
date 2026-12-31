// YPaseo fork: see YPASEO.md (voice messages). The recording that was copied last. The app keeps it
// with its words, which no system clipboard could. The Mac app also puts the file on the clipboard
// of the Mac (packages/desktop/src/ypaseo-copy-audio.ts), so it can be pasted anywhere.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { invokeDesktopCommand } from "@/desktop/electron/invoke";
import { getDesktopHost } from "@/desktop/host";
import { sameBytes, type VoiceFile } from "./voice-file";

const copied = createStore<{ audio: VoiceFile | null }>(() => ({ audio: null }));

export const useCopiedAudio = () => useStore(copied, (state) => state.audio);

/** True when other apps can paste it too. */
export async function copyAudio(audio: VoiceFile): Promise<boolean> {
  copied.setState({ audio });
  if (!getDesktopHost()) return false;
  const { fileName, bytes } = audio;
  return invokeDesktopCommand<boolean>("ypaseo_copy_audio", { fileName, bytes });
}

/** A pasted file with the words and the length it had when it was copied here. */
export function recognizeAudio(pasted: VoiceFile): VoiceFile {
  const { audio } = copied.getState();
  return audio && sameBytes(audio.bytes, pasted.bytes) ? { ...audio, ...pasted } : pasted;
}
