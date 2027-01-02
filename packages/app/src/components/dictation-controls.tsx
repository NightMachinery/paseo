import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import X from "lucide-react-native/icons/x";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import RefreshCcw from "lucide-react-native/icons/refresh-ccw";
import Download from "lucide-react-native/icons/download";
import Pencil from "lucide-react-native/icons/pencil";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { describeNotice } from "./dictation-toasts";
import { FOOTER_HEIGHT } from "@/constants/layout";
import { awaitsDictationDecision, type DictationStatus } from "@/dictation";
import type { Theme } from "@/styles/theme";
import {
  DICTATION_BUTTON_SIZE,
  DictationButton,
  DictationReadout,
  DictationSpinner,
} from "./dictation-accent";

interface DictationOverlayProps {
  volume: number;
  isHearingSilence?: boolean;
  duration: number;
  status: DictationStatus;
  onCancel: () => void;
  onAccept: () => void;
  onAcceptAndSend: () => void;
  onRetry?: () => void;
  onSaveRecording?: () => void;
  onDiscard: () => void;
}

/** What the bar says in place of the sound level: that the recording waits, or what went wrong. */
function noticeInBar(t: TFunction, status: DictationOverlayProps["status"]): string | null {
  if (status.kind === "paused") return t("message.dictation.recordingPaused");
  if ((status.kind === "failed" || status.kind === "empty") && status.notice) {
    return describeNotice(t, status.notice).message;
  }
  return null;
}

/**
 * Fills the composer while a recording is captured, transcribed or waiting on a decision. It holds
 * controls only, at one size. `DictationToasts` says what went wrong.
 */
export function DictationOverlay({
  volume,
  isHearingSilence,
  duration,
  status,
  onCancel,
  onAccept,
  onAcceptAndSend,
  onRetry,
  onSaveRecording,
  onDiscard,
}: DictationOverlayProps) {
  const { t } = useTranslation();
  const awaitsDecision = awaitsDictationDecision(status);

  if (status.kind === "idle") {
    return null;
  }

  const notice = noticeInBar(t, status);
  // Gray while the microphone delivers only silence, so a muted or misrouted input shows at once.
  const silent = status.kind === "recording" && Boolean(isHearingSilence);
  const onSurfaceIcon = silent ? onSilentIconMapping : onAccentIconMapping;

  return (
    <View testID="dictation-bar" style={[styles.container, silent && styles.containerSilent]}>
      <DictationButton
        tone="dim"
        size="regular"
        silent={silent}
        onPress={awaitsDecision ? onDiscard : onCancel}
        accessibilityLabel={t(
          awaitsDecision ? "message.dictation.discard" : "message.dictation.cancel",
        )}
      >
        <ThemedX uniProps={onSurfaceIcon} strokeWidth={2.5} />
      </DictationButton>

      <View style={styles.center}>
        {notice ? (
          <Text
            testID="dictation-notice"
            accessibilityLiveRegion="polite"
            numberOfLines={2}
            style={styles.notice}
          >
            {notice}
          </Text>
        ) : (
          <DictationReadout
            status={status}
            volume={silent ? 0 : volume}
            duration={duration}
            size="regular"
            silent={silent}
          />
        )}
      </View>

      <View style={styles.actions}>
        <DictationActions
          status={status}
          silent={silent}
          onAccept={onAccept}
          onAcceptAndSend={onAcceptAndSend}
          onRetry={
            status.kind === "empty" && status.notice?.reason === "no-audio" ? undefined : onRetry
          }
          onSaveRecording={onSaveRecording}
        />
      </View>
    </View>
  );
}

function DictationActions({
  status,
  silent,
  onAccept,
  onAcceptAndSend,
  onRetry,
  onSaveRecording,
}: Pick<
  DictationOverlayProps,
  "status" | "onAccept" | "onAcceptAndSend" | "onRetry" | "onSaveRecording"
> & { silent: boolean }) {
  const { t } = useTranslation();

  if (status.kind === "uploading" || awaitsDictationDecision(status)) {
    const retry = onRetry ? (
      <DictationButton
        tone="solid"
        size="regular"
        onPress={onRetry}
        accessibilityLabel={t("message.dictation.retry")}
      >
        <ThemedRefreshCcw uniProps={accentIconMapping} strokeWidth={2.5} />
      </DictationButton>
    ) : null;
    return (
      <>
        {onSaveRecording ? (
          <DictationButton
            tone="soft"
            size="regular"
            onPress={onSaveRecording}
            accessibilityLabel={t("message.dictation.saveRecording")}
          >
            <ThemedDownload uniProps={onAccentIconMapping} strokeWidth={2.5} />
          </DictationButton>
        ) : null}
        {status.kind === "uploading" ? <DictationSpinner size="regular" /> : retry}
      </>
    );
  }
  return (
    <>
      <DictationButton
        tone="soft"
        size="regular"
        silent={silent}
        onPress={onAccept}
        accessibilityLabel={t("message.dictation.insert")}
      >
        <ThemedPencil
          uniProps={silent ? onSilentIconMapping : onAccentIconMapping}
          strokeWidth={2.5}
        />
      </DictationButton>
      <DictationButton
        tone="solid"
        size="regular"
        silent={silent}
        onPress={onAcceptAndSend}
        accessibilityLabel={t("message.dictation.insertAndSend")}
      >
        <ThemedArrowUp
          uniProps={silent ? silentIconMapping : accentIconMapping}
          strokeWidth={2.5}
        />
      </DictationButton>
    </>
  );
}

const ThemedX = withUnistyles(X);
const ThemedArrowUp = withUnistyles(ArrowUp);
const ThemedDownload = withUnistyles(Download);
const ThemedPencil = withUnistyles(Pencil);
const ThemedRefreshCcw = withUnistyles(RefreshCcw);

const onAccentIconMapping = (theme: Theme) => ({
  color: theme.colors.accentForeground,
  size: theme.iconSize.lg,
});
const accentIconMapping = (theme: Theme) => ({
  color: theme.colors.accent,
  size: theme.iconSize.lg,
});
const onSilentIconMapping = (theme: Theme) => ({
  color: theme.colors.foreground,
  size: theme.iconSize.lg,
});
const silentIconMapping = (theme: Theme) => ({
  color: theme.colors.surface3,
  size: theme.iconSize.lg,
});

const styles = StyleSheet.create((theme) => ({
  container: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    height: FOOTER_HEIGHT,
    borderRadius: theme.borderRadius["2xl"],
    paddingHorizontal: theme.spacing[4],
    backgroundColor: theme.colors.accent,
  },
  containerSilent: {
    backgroundColor: theme.colors.surface3,
  },
  notice: {
    color: theme.colors.accentForeground,
    textAlign: "center",
    flexShrink: 1,
  },
  center: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
  },
  // Room for both buttons in every state, so the timer stays centered on the same point.
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
    width: DICTATION_BUTTON_SIZE.regular * 2 + theme.spacing[2],
  },
}));
