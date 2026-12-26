// YPaseo fork: see YPASEO.md.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { ToastApi } from "@/components/toast-host";
import { useToast } from "@/contexts/toast-api-context";
import { speechEngine } from "./engine";
import { speechPlayer } from "./player";
import type { SpeechRequest, SpeechSpeed } from "./types";

export const SPEECH_TEXT = {
  slow: "Play slowly",
  natural: "Play at natural speed",
  naturalShort: "1×",
  stop: "Stop",
  inlineHint: "Play slowly. Shift-click or right-click: natural speed",
  showText: "Show text",
  hideText: "Hide text",
  showMeaning: "Show meaning",
  hideMeaning: "Hide meaning",
  noVoice: (language: string) => `This device has no voice for “${language}”`,
  failed: "Could not play this text",
} as const;

/** Marks for the keyboard commands (ypaseo/evil/commands/speech.web.ts) and the hint colours. */
export const speechDataSet = {
  line: { ypaseoSpeech: "line" },
  playing: { ypaseoPlaying: "true" },
  control: { ypaseoHint: "media" },
} as const;

/** Toggles: the same text at the same speed stops it. Says why when nothing is heard. */
export async function speakWithToast(
  request: SpeechRequest,
  toast: Pick<ToastApi, "error">,
): Promise<void> {
  if (!request.text) return;
  try {
    const outcome = await speechPlayer.toggle(request);
    if (outcome === "no-voice") toast.error(SPEECH_TEXT.noVoice(request.language));
  } catch {
    toast.error(SPEECH_TEXT.failed);
  }
}

export function useSpeak(language: string) {
  const toast = useToast();
  return useCallback(
    (text: string, speed: SpeechSpeed) => void speakWithToast({ text, language, speed }, toast),
    [language, toast],
  );
}

/** `readText` may read the page, so the text needs no state of its own. */
export function useSpokenSpeed(readText: () => string, language: string): SpeechSpeed | null {
  const read = () => speechPlayer.speedOf(readText(), language);
  return useSyncExternalStore(speechPlayer.subscribe, read, () => null);
}

/** Something on screen can be heard: get the voice ready, so the first press is not slow. */
export function usePreparedSpeech(language: string): void {
  useEffect(() => speechEngine.prepare(language), [language]);
}
