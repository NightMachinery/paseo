// YPaseo fork: see YPASEO.md.
import { useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { MarkdownStreamingContext } from "@/components/markdown/streaming-context";
import type { ToastApi } from "@/components/toast-host";
import { useToast } from "@/contexts/toast-api-context";
import { soundsOf, type Hearable } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { speechEngine } from "./engine";
import { hostSounds } from "./host-sounds";
import { speechPlayer, type Playback } from "./player";
import type { SpeechSpeed } from "./types";

/** Not every phone knows the names of languages. */
function languageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(tag);
    return name && name !== tag ? `in ${name}` : "here";
  } catch {
    return "here";
  }
}

export const SPEECH_TEXT = {
  slow: "Play slowly",
  natural: "Play at natural speed",
  naturalShort: "1×",
  stop: "Stop",
  inlineHint: "Play slowly. Shift-click: natural speed. Hold: ask about it",
  marked: "marked to ask about",
  markHint: "Hold to ask about it in your next message",
  unmarkHint: "Hold to take the mark back",
  next: "Next part",
  showText: "Show the text",
  translate: "Show the translation",
  quiz: "Guess first, then show the translation",
  goodAnswer: "A good answer",
  compare: "Show a good answer",
  help: "Help",
  answer: "Show the answer",
  write: (language: string) => `Write it ${languageName(language)}`,
  writeAgain: "Write it again",
  say: "Say it",
  sayAgain: "Say it again",
  you: "You",
  playSaid: "Play what you said",
  starting: "Opening the microphone…",
  uploading: "Sending it to the host…",
  uploadFailed: "The host did not get it.",
  retry: "Try again",
  removeSaid: "Remove",
  listen: "Hear it first",
  target: "How it sounds",
  cannotHear: "This chat’s model cannot listen to a recording. Pick another model to say it.",
  heardNothing: "The microphone heard nothing. Check which one is on, and try again.",
  saidFailed: "Could not record or play that",
  saidIsGone: "This recording is no longer on this device",
  microphone: {
    permissionDenied: "Allow YPaseo to use the microphone, and try again.",
    insecureContext: "The microphone needs HTTPS or localhost.",
    unsupported: "This browser cannot record.",
    noMicrophone: "No microphone found.",
    startFailed: "The microphone did not start.",
  },
  takeOut: (word: string) => `Take out ${word}`,
  coverHint: "Press to cover it again",
  hide: "Hide again",
  whole: "meaning of the whole word",
  part: (index: number, count: number) => `part ${index + 1} of ${count}`,
  covered: (index: number, count: number) => `Covered word ${index + 1} of ${count}`,
  grammar: "Explain grammar",
  grammarHint: "Ask about the grammar of this sentence in your next message",
  uncoverFirst: "Uncover the word first",
  noVoice: (language: string) => `No voice for “${language}” on this device or a connected Mac`,
  noVoiceAtAll: "No voice for that language on this device or a connected Mac",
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
  request: Playback,
  toast: Pick<ToastApi, "error">,
  restart = false,
): Promise<void> {
  if (!request.text) return;
  try {
    const outcome = await (restart ? speechPlayer.speak(request) : speechPlayer.toggle(request));
    if (outcome === "no-voice") toast.error(SPEECH_TEXT.noVoice(request.language));
  } catch {
    toast.error(SPEECH_TEXT.failed);
  }
}

export function useSpeak(language: string) {
  const toast = useToast();
  const { serverId, agentId } = useAssistantFileLinkEnvironment();
  return useCallback(
    (text: string, speed: SpeechSpeed, restart = false, wordId?: string) =>
      void speakWithToast({ text, language, speed, serverId, agentId, wordId }, toast, restart),
    [language, serverId, agentId, toast],
  );
}

/** `readText` may read the page, so the text needs no state of its own. */
export function useSpokenSpeed(
  readText: () => string,
  language: string,
  wordId?: string,
): SpeechSpeed | null {
  const read = () => speechPlayer.speedOf(readText(), language, wordId);
  return useSyncExternalStore(speechPlayer.subscribe, read, () => null);
}

// Long enough that a row that only scrolls past asks for nothing.
const FETCH_DELAY_MS = 500;

/**
 * Something on screen can be heard: gets its voice ready, and its sounds once they are finished, so
 * that a press is heard at once. `read` may read the page.
 */
export function usePreparedSpeech(read: () => Hearable[]): void {
  const streaming = useContext(MarkdownStreamingContext);
  const { serverId, agentId } = useAssistantFileLinkEnvironment();
  // Asks again when the connection is back.
  const isConnected = useHostRuntimeIsConnected(serverId ?? "");
  useEffect(() => {
    if (streaming) return;
    let takeBack = () => {};
    for (const { language } of read()) speechEngine.prepare(language);
    const timer = setTimeout(() => {
      const sounds = soundsOf(read());
      if (sounds.length > 0) takeBack = hostSounds.want({ serverId, agentId, sounds });
    }, FETCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      takeBack();
    };
  }, [read, serverId, agentId, isConnected, streaming]);
}
