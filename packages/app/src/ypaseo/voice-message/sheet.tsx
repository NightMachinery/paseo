// YPaseo fork: see YPASEO.md (voice messages). What a tap on a voice message opens: hear it, read
// what was understood, and take either of them along.
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import Copy from "lucide-react-native/icons/copy";
import FileMusic from "lucide-react-native/icons/file-music";
import Play from "lucide-react-native/icons/play";
import Square from "lucide-react-native/icons/square";
import TextCursorInput from "lucide-react-native/icons/text-cursor-input";
import X from "lucide-react-native/icons/x";
import { StyleSheet } from "react-native-unistyles";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { useToast } from "@/contexts/toast-api-context";
import type { Sound } from "../speech/host-sounds";
import { speechPlayer } from "../speech/player";
import { copyAudio } from "./audio-clipboard";
import type { VoiceFile } from "./voice-file";

/** Any text the player tells apart from what the cards speak. */
const PLAYED_AS = "voice-message";

export interface VoiceSheetProps {
  /** Tells recordings apart. */
  id: string;
  voice: Omit<VoiceFile, "bytes"> & { wordsLater?: boolean };
  load: () => Promise<Sound>;
  onClose: () => void;
  onRemove?: () => void;
  onSendAsText?: () => void;
  /** Says what the model gets when it is not the recording. */
  note?: string;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useCopyAudio(voice: Omit<VoiceFile, "bytes">, load: () => Promise<Sound>) {
  const toast = useToast();
  return useCallback(async () => {
    try {
      const everywhere = await copyAudio({ ...(await load()), ...voice });
      if (everywhere) toast.copied("Audio");
      else toast.show("Audio copied. In a chat of this app: +, Paste audio.");
    } catch (error) {
      toast.error(`Could not copy the audio: ${messageOf(error)}`);
    }
  }, [load, toast, voice]);
}

export function VoiceSheet({
  id,
  voice,
  load,
  onClose,
  onRemove,
  onSendAsText,
  note,
}: VoiceSheetProps) {
  const toast = useToast();
  const { transcript, wordsLater } = voice;
  const noWords = wordsLater
    ? "Transcribing… The text appears here when it is ready."
    : "No text was understood for this recording.";
  const readPlaying = () => speechPlayer.speedOf(id, PLAYED_AS) !== null;
  const playing = useSyncExternalStore(speechPlayer.subscribe, readPlaying, () => false);
  const [sound, setSound] = useState<Sound | null>(null);
  const loadOnce = useCallback(async () => {
    const loaded = sound ?? (await load());
    setSound(loaded);
    return loaded;
  }, [load, sound]);
  const play = useCallback(() => {
    speechPlayer
      .toggle({ text: id, language: PLAYED_AS, speed: "natural", load: loadOnce })
      .catch((error) => toast.error(`Could not play it: ${messageOf(error)}`));
  }, [id, loadOnce, toast]);
  const close = useCallback(() => {
    if (speechPlayer.speedOf(id, PLAYED_AS)) speechPlayer.stop();
    onClose();
  }, [id, onClose]);
  const copyText = useCallback(async () => {
    await Clipboard.setStringAsync(transcript ?? "");
    toast.copied("Text");
  }, [toast, transcript]);
  const copySound = useCopyAudio(voice, loadOnce);
  const sendAsText = useCallback(() => {
    close();
    onSendAsText?.();
  }, [close, onSendAsText]);
  const remove = useCallback(() => {
    close();
    onRemove?.();
  }, [close, onRemove]);
  const header = useMemo(() => ({ title: voiceTitle(voice) }), [voice]);
  return (
    <AdaptiveModalSheet visible onClose={close} testID="voice-sheet" header={header}>
      <View style={styles.body}>
        <View style={styles.actions}>
          <Button size="sm" leftIcon={playing ? Square : Play} onPress={play} testID="voice-play">
            {playing ? "Stop" : "Play"}
          </Button>
          {transcript ? (
            <Button
              size="sm"
              variant="outline"
              leftIcon={Copy}
              onPress={copyText}
              testID="voice-copy-text"
            >
              Copy text
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            leftIcon={FileMusic}
            onPress={copySound}
            testID="voice-copy-audio"
          >
            Copy audio
          </Button>
          {onSendAsText && transcript ? (
            <Button
              size="sm"
              variant="outline"
              leftIcon={TextCursorInput}
              onPress={sendAsText}
              testID="voice-send-as-text"
            >
              Send as text instead
            </Button>
          ) : null}
          {onRemove ? (
            <Button size="sm" variant="outline" leftIcon={X} onPress={remove} testID="voice-remove">
              Remove
            </Button>
          ) : null}
        </View>
        {note ? <Text style={styles.note}>{note}</Text> : null}
        <Text selectable style={transcript ? styles.words : styles.note} testID="voice-transcript">
          {transcript ?? noWords}
        </Text>
      </View>
    </AdaptiveModalSheet>
  );
}

function clock(durationMs: number): string {
  const seconds = Math.round(durationMs / 1000);
  return `${Math.floor(seconds / 60)}:${two(seconds % 60)}`;
}
const two = (part: number) => String(part).padStart(2, "0");

export function voiceTitle({
  transcript,
  durationMs,
  fileName,
}: Omit<VoiceFile, "bytes" | "mimeType">): string {
  if (durationMs) return `Voice ${clock(durationMs)}`;
  return transcript ? "Voice" : fileName;
}

const styles = StyleSheet.create((theme) => ({
  body: { gap: theme.spacing[4], paddingBottom: theme.spacing[4] },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  words: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    lineHeight: theme.fontSize.base * 1.5,
  },
  note: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
