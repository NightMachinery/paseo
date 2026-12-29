// YPaseo fork: see YPASEO.md. The microphone of an exercise card. The reader's voice itself goes to
// the model with their next message; nothing here turns it into text or judges it.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { Mic, Play, Square } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { AudioCaptureStartError } from "@/audio";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useToast } from "@/contexts/toast-api-context";
import { useDictationAudioSource } from "@/hooks/use-dictation-audio-source";
import type { Theme } from "@/styles/theme";
import { styles as cardStyles } from "./card-parts";
import { speechPlayer } from "./player";
import { forgetSaid } from "./said-store";
import {
  dropUpload,
  finishSaying,
  startSaying,
  stopSaying,
  uploadSaid,
  useSayIt,
  type Said,
  type Sayer,
} from "./say-it-state";
import { SPEECH_TEXT, speechDataSet, useSpokenSpeed } from "./use-speech";
import type { Recording } from "./word-question-schema";

const RECORDING = { ...speechDataSet.control, ypaseoRecording: "true" } as const;
const MAX_SECONDS = 60;
/** The microphone may still hand over its last samples while the card goes away. */
const LAST_SAMPLES_MS = 300;

export const clock = (seconds: number) =>
  `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

export function SayIt({
  card,
  prompt,
  language,
  hears,
  editable,
  said,
  say,
}: {
  card: string;
  prompt: string;
  language: string;
  /** Whether the model can listen; null while that is not known. */
  hears: boolean | null;
  editable: boolean;
  /** The recording in the draft, or the one that was sent. */
  said: (Said & { file?: Recording["file"] }) | null;
  say: (recording?: Recording) => void;
}) {
  const { serverId = "" } = useAssistantFileLinkEnvironment();
  const isRecording = useSayIt((state) => state.recording === card);
  const upload = useSayIt((state) => state.uploads[card]);
  const sayer = useMemo(() => ({ card, prompt, serverId, say }), [card, prompt, serverId, say]);
  const start = useCallback(() => {
    speechPlayer.stop();
    startSaying(card);
  }, [card]);
  if (isRecording) return <Recorder sayer={sayer} />;
  const offers = editable && hears === true;
  if (upload) {
    return (
      <Row>
        <PlaySaid said={upload.said} language={language} />
        <Upload sayer={sayer} {...upload} onAgain={offers ? start : null} />
      </Row>
    );
  }
  if (!said && !offers) return null;
  return (
    <Row>
      {said ? <PlaySaid said={said} language={language} /> : null}
      {offers ? <RecordButton again={said !== null} onPress={start} /> : null}
      {said?.file ? <RemoveSaid id={said.id} say={say} /> : null}
    </Row>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <View style={styles.row} dataSet={markdownCopyDataSet.ignore} testID="say-it-row">
      {children}
    </View>
  );
}

/** On its way to the host, or waiting to be sent again. */
function Upload({
  sayer,
  said,
  failed,
  onAgain,
}: {
  sayer: Sayer;
  said: Said;
  failed: boolean;
  onAgain: (() => void) | null;
}) {
  const retry = useCallback(() => void uploadSaid(sayer, said), [sayer, said]);
  const drop = useCallback(() => dropUpload(sayer.card), [sayer]);
  return (
    <>
      <Text style={styles.note} testID="say-it-status">
        {failed ? SPEECH_TEXT.uploadFailed : SPEECH_TEXT.uploading}
      </Text>
      {failed ? (
        <>
          <SmallButton label={SPEECH_TEXT.retry} onPress={retry} />
          {onAgain ? <RecordButton again onPress={onAgain} /> : null}
          <SmallButton label={SPEECH_TEXT.removeSaid} onPress={drop} />
        </>
      ) : null}
    </>
  );
}

/** Takes the recording out of the draft. One that was sent stays, as the message has it. */
function RemoveSaid({ id, say }: { id: string; say: () => void }) {
  const remove = useCallback(() => {
    say();
    void forgetSaid(id).catch(() => {});
  }, [id, say]);
  return <SmallButton label={SPEECH_TEXT.removeSaid} onPress={remove} />;
}

function RecordButton({ again, onPress }: { again: boolean; onPress: () => void }) {
  return (
    <PressHighlight
      highlightStyle={cardStyles.highlighted}
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={buttonStyle}
      dataSet={speechDataSet.control}
      testID="say-it"
    >
      <ThemedMic size={16} />
      <Text style={again ? cardStyles.secondary : styles.label}>
        {again ? SPEECH_TEXT.sayAgain : SPEECH_TEXT.say}
      </Text>
    </PressHighlight>
  );
}

function SmallButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressHighlight
      highlightStyle={cardStyles.highlighted}
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={buttonStyle}
      dataSet={speechDataSet.control}
      testID="say-it-more"
    >
      <Text style={cardStyles.secondary}>{label}</Text>
    </PressHighlight>
  );
}

function PlaySaid({ said, language }: { said: Said; language: string }) {
  const toast = useToast();
  const { id, seconds } = said;
  const read = useCallback(() => id, [id]);
  const playing = useSpokenSpeed(read, language, id) !== null;
  const press = useCallback(() => {
    speechPlayer.toggle({ text: id, language, speed: "natural", wordId: id, recording: id }).then(
      (outcome) => outcome === "no-voice" && toast.error(SPEECH_TEXT.saidIsGone),
      () => toast.error(SPEECH_TEXT.saidFailed),
    );
  }, [id, language, toast]);
  return (
    <PressHighlight
      highlightStyle={cardStyles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={playing ? SPEECH_TEXT.stop : SPEECH_TEXT.playSaid}
      hitSlop={4}
      onPress={press}
      style={buttonStyle}
      dataSet={speechDataSet.control}
      testID="say-it-play"
    >
      {playing ? <ThemedStop size={14} /> : <ThemedPlay size={14} />}
      <Text style={styles.label}>{`${SPEECH_TEXT.you} ${clock(seconds)}`}</Text>
    </PressHighlight>
  );
}

/** Records from the moment it is there. When it goes away early, what was said until then counts. */
function Recorder({ sayer }: { sayer: Sayer }) {
  const toast = useToast();
  const segments = useRef<string[]>([]);
  const ended = useRef(false);
  const [since, setSince] = useState<number | null>(null);
  const finish = useRef(async () => {});
  finish.current = async () => {
    const heard = await finishSaying(sayer, segments.current);
    if (!heard) toast.error(SPEECH_TEXT.heardNothing);
  };
  const source = useDictationAudioSource({
    onPcmSegment: useCallback((segment: string) => void segments.current.push(segment), []),
    onInterruption: useCallback(() => void end.current(), []),
  });
  const { start, stop, volume } = source;
  const end = useRef(async () => {});
  end.current = async () => {
    if (ended.current) return;
    ended.current = true;
    try {
      await stop();
      await finish.current();
    } catch {
      toast.error(SPEECH_TEXT.saidFailed);
    } finally {
      stopSaying(sayer.card);
    }
  };
  const { card } = sayer;
  const fail = useRef(toast.error);
  fail.current = toast.error;
  useEffect(() => {
    const run = async () => {
      try {
        await start();
        setSince(Date.now());
      } catch (error) {
        if (ended.current) return;
        ended.current = true;
        const reason = error instanceof AudioCaptureStartError ? error.reason : "startFailed";
        fail.current(SPEECH_TEXT.microphone[reason]);
        stopSaying(card);
      }
    };
    void run();
    return () => {
      if (ended.current) return;
      ended.current = true;
      if (useSayIt.getState().givenUp === card) return;
      setTimeout(() => void finish.current().catch(() => {}), LAST_SAMPLES_MS);
      stopSaying(card);
    };
  }, [card, start]);
  useEffect(() => {
    if (since === null) return;
    const timer = setTimeout(() => void end.current(), MAX_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [since]);
  const onStop = useCallback(() => void end.current(), []);
  const level = useMemo(
    () => [styles.level, { width: `${Math.round(Math.min(1, volume * 2) * 100)}%` as const }],
    [volume],
  );
  return (
    <Row>
      <PressHighlight
        highlightStyle={cardStyles.highlighted}
        accessibilityRole="button"
        disabled={since === null}
        hitSlop={4}
        onPress={onStop}
        style={buttonStyle}
        dataSet={RECORDING}
        testID="say-it"
      >
        <ThemedStopRecording size={14} />
        <Text style={styles.label}>{SPEECH_TEXT.stop}</Text>
      </PressHighlight>
      <View style={styles.meter}>
        <View style={level} />
      </View>
      <Elapsed since={since} />
    </Row>
  );
}

function Elapsed({ since }: { since: number | null }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [since]);
  const seconds = since === null || now === null ? 0 : Math.max(0, now - since) / 1000;
  return (
    <Text style={styles.note} testID="say-it-status">
      {since === null ? SPEECH_TEXT.starting : clock(Math.floor(seconds))}
    </Text>
  );
}

const buttonStyle = ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
  styles.button,
  hovered && cardStyles.highlighted,
];

const accent = (theme: Theme) => ({ color: theme.colors.accentBright });
const ThemedMic = withUnistyles(Mic, accent);
const ThemedPlay = withUnistyles(Play, accent);
const ThemedStop = withUnistyles(Square, accent);
const ThemedStopRecording = withUnistyles(Square, (theme: Theme) => ({
  color: theme.colors.statusDanger,
  fill: theme.colors.statusDanger,
}));

const styles = StyleSheet.create((theme) => ({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[2] },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    minHeight: 32,
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
  },
  label: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
  },
  note: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  meter: {
    width: 64,
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: theme.colors.surface3,
  },
  level: { height: 6, borderRadius: 3, backgroundColor: theme.colors.accentBright },
}));
