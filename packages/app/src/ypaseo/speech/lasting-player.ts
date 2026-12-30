// YPaseo fork: see YPASEO.md. One player for all spoken texts on a phone. Giving the next file to it
// takes 25 ms until the sound starts, and a new player 67 ms (Android emulator).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";
import { playFile } from "@/audio/file-playback";
import type { Sound } from "./host-sounds";

/** It holds a decoder, so it goes when nothing was heard for a while. */
const IDLE_MS = 60_000;

let player: AudioPlayer | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let count = 0;

function letGo() {
  player?.remove();
  player = null;
}

/** Android takes 0.2 s for the first player of the app. Without a sound it holds no decoder. */
export function preparePlayer() {
  player ??= createAudioPlayer(null, { updateInterval: 100 });
}

/** Settles when the sound has ended. Rejects when it could not be played, or was stopped. */
export async function playSound({ bytes, mimeType }: Sound, signal: AbortSignal): Promise<void> {
  await setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    interruptionMode: "duckOthers",
    interruptionModeAndroid: "duckOthers",
  });
  if (signal.aborted) throw new Error("Playback stopped");
  clearTimeout(idle);
  // Two in turn: the player may still have the last one open.
  const extension = mimeType === "audio/wav" ? "wav" : "m4a";
  const file = new File(Paths.cache, `ypaseo-speech-${count++ % 2}.${extension}`);
  file.write(bytes);
  if (player) player.replace(file.uri);
  else player = createAudioPlayer(file.uri, { updateInterval: 100 });
  try {
    await playFile(player, signal, () => {});
  } catch (error) {
    // One that failed is not used again.
    if (!signal.aborted) letGo();
    throw error;
  } finally {
    clearTimeout(idle);
    idle = setTimeout(letGo, IDLE_MS);
  }
}
