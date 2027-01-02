// YPaseo fork: see YPASEO.md. Under the text of a message: one pill for each dictation in it that
// failed, to try it again or remove it.
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import MicOff from "lucide-react-native/icons/mic-off";
import RefreshCcw from "lucide-react-native/icons/refresh-ccw";
import X from "lucide-react-native/icons/x";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { DictationWrapSettings } from "@getpaseo/protocol/speech/rpc-schemas";
import { Button } from "@/components/ui/button";
import {
  getDictationRecordingStore,
  type DictationRecording,
  type DictationRecordingOutcome,
} from "@/dictation/recordings";
import { transcribeRecording } from "@/dictation/recordings/transcribe-recording";
import { useDictationRecordings } from "@/dictation/recordings/use-dictation-recordings";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import {
  failedDictationKey,
  formatRecordingLength,
  placeTranscript,
  removeFailedDictations,
} from "./token";

interface FailedDictationPillsProps {
  /** Space separated, so an unchanged list is an unchanged prop. */
  keys: string;
  client: DaemonClient | null;
  wrap: DictationWrapSettings | undefined;
  getText: () => string;
  replaceText: (text: string) => void;
}

const ThemedMicOff = withUnistyles(MicOff);
const failedIcon = (theme: Theme) => ({ color: theme.colors.destructive });

export function FailedDictationPills({ keys, ...rest }: FailedDictationPillsProps) {
  return keys ? <Pills keys={keys} {...rest} /> : null;
}

function Pills({ keys, ...rest }: FailedDictationPillsProps) {
  const { recordings } = useDictationRecordings();
  if (!recordings) return null;
  return (
    <View style={styles.list}>
      {keys.split(" ").map((key) => (
        <Pill
          key={key}
          tokenKey={key}
          recording={recordings.find(({ id }) => failedDictationKey(id) === key)}
          {...rest}
        />
      ))}
    </View>
  );
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function Pill({
  tokenKey,
  recording,
  client,
  wrap,
  getText,
  replaceText,
}: Omit<FailedDictationPillsProps, "keys"> & {
  tokenKey: string;
  recording: DictationRecording | undefined;
}) {
  const [retrying, setRetrying] = useState(false);
  const why = useReason(recording);

  const retry = useCallback(async () => {
    if (!recording) return;
    setRetrying(true);
    const outcome = await transcribe(client, recording);
    setRetrying(false);
    if (outcome.kind === "transcribed") {
      replaceText(placeTranscript(getText(), tokenKey, outcome.text, wrap));
    }
  }, [client, getText, recording, replaceText, tokenKey, wrap]);
  const remove = useCallback(
    () => replaceText(removeFailedDictations(getText(), [tokenKey])),
    [getText, replaceText, tokenKey],
  );

  const length = recording ? ` ${formatRecordingLength(recording.durationMs)}` : "";
  return (
    <View style={styles.pill} testID="failed-dictation">
      <ThemedMicOff size={ICON_SIZE.sm} uniProps={failedIcon} />
      <Text style={styles.words} numberOfLines={4} testID="failed-dictation-reason">
        <Text style={styles.title}>{`Dictation${length} failed`}</Text>
        {why ? `  ${why}` : ""}
      </Text>
      {recording ? (
        <Button
          variant="ghost"
          size="sm"
          leftIcon={RefreshCcw}
          loading={retrying}
          onPress={retry}
          testID="failed-dictation-retry"
        >
          Try again
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        leftIcon={X}
        disabled={retrying}
        onPress={remove}
        accessibilityLabel="Remove the failed dictation"
        testID="failed-dictation-remove"
      >
        {null}
      </Button>
    </View>
  );
}

/** Transcribes the saved audio, unless Settings has done that meanwhile. */
async function transcribe(
  client: DaemonClient | null,
  { id, outcome }: DictationRecording,
): Promise<DictationRecordingOutcome> {
  if (outcome.kind === "transcribed") return outcome;
  const store = getDictationRecordingStore();
  let result: DictationRecordingOutcome;
  try {
    if (!client?.isConnected) throw new Error("The host is not connected.");
    const segments = await store.loadSegments(id);
    if (!segments?.length) throw new Error("Its audio is no longer on this device.");
    result = await transcribeRecording(client, segments);
  } catch (error) {
    result = { kind: "failed", error: messageOf(error) };
  }
  await store.setOutcome(id, result).catch(() => undefined);
  return result;
}

function useReason(recording: DictationRecording | undefined): string {
  const { t } = useTranslation();
  if (!recording) return "Its audio is no longer on this device.";
  const { outcome } = recording;
  if (outcome.kind === "failed") return outcome.error;
  if (outcome.kind !== "empty") return "";
  if (outcome.reason === "no-audio") return t("message.dictation.empty.noAudio");
  if (outcome.reason === "silent-audio") return t("message.dictation.empty.silentAudio");
  return t("message.dictation.empty.noSpeech");
}

const styles = StyleSheet.create((theme) => ({
  list: { gap: theme.spacing[1], paddingBottom: theme.spacing[2] },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: theme.spacing[2],
    paddingLeft: theme.spacing[3],
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.destructive,
    borderRadius: theme.borderRadius["2xl"],
  },
  title: { color: theme.colors.foreground, fontWeight: theme.fontWeight.medium },
  words: { flexShrink: 1, color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
