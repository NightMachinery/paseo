import { useCallback, useState } from "react";
import { Platform, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import * as native from "@getpaseo/expo-two-way-audio";
import type { HeadsetMicTestOutcome, HeadsetMicTestReport } from "@getpaseo/expo-two-way-audio";
import { AppearanceText as Text } from "@/appearance/text";
import { Button } from "@/components/ui/button";
import { settingsStyles } from "@/styles/settings";
import { groupHeadsetMicTest } from "./groups";

const KEY = "settings.diagnostics.headsetMicTest";

/**
 * Settings > Diagnostics: measure several ways of opening a Bluetooth headset microphone.
 * Android only. The native side logs one line per method; the row shows a short summary.
 */
export function HeadsetMicTestRow() {
  if (Platform.OS !== "android") return null;
  return <AndroidHeadsetMicTestRow />;
}

function AndroidHeadsetMicTestRow() {
  const { t } = useTranslation();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = useCallback(async () => {
    setRunning(true);
    setMessage(
      t(`${KEY}.speak`, { defaultValue: "Speak (count out loud) until the test finishes." }),
    );
    try {
      const permission = await native.getMicrophonePermissionsAsync();
      if (!permission.granted && !(await native.requestMicrophonePermissionsAsync()).granted) {
        setMessage(
          t(`${KEY}.permission`, { defaultValue: "Allow microphone access and try again." }),
        );
        return;
      }
      await native.initialize();
      setMessage(describeReport(t, await native.runHeadsetMicTestAsync()));
    } catch (error) {
      setMessage(
        t(`${KEY}.error`, {
          defaultValue: "The test could not run: {{message}}",
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setRunning(false);
    }
  }, [t]);

  const handlePress = useCallback(() => {
    void run();
  }, [run]);

  return (
    <View style={settingsStyles.row} testID="headset-mic-test-row">
      <View style={settingsStyles.rowContent}>
        <Text style={settingsStyles.rowTitle}>
          {t(`${KEY}.title`, { defaultValue: "Test headset microphone" })}
        </Text>
        <Text style={settingsStyles.rowHint}>
          {message ??
            t(`${KEY}.hint`, {
              defaultValue: "Tries several ways to record from a Bluetooth headset (about 30 s)",
            })}
        </Text>
      </View>
      <Button variant="secondary" onPress={handlePress} disabled={running}>
        {running
          ? t(`${KEY}.running`, { defaultValue: "Testing..." })
          : t(`${KEY}.run`, { defaultValue: "Test" })}
      </Button>
    </View>
  );
}

function describeReport(t: TFunction, report: HeadsetMicTestReport): string {
  switch (report.status) {
    case "ok":
      break;
    case "no_headset":
      return t(`${KEY}.noHeadset`, { defaultValue: "Connect a Bluetooth headset first." });
    case "busy":
      return t(`${KEY}.busy`, { defaultValue: "Stop dictation or voice mode first." });
    case "unsupported":
      return t(`${KEY}.unsupported`, {
        defaultValue: "This app build has no headset microphone test.",
      });
    default:
      return t(`${KEY}.failed`, { defaultValue: "The test could not run." });
  }
  const groups = groupHeadsetMicTest(report.results).map((group) =>
    describeGroup(t, group.outcome, group.methods.join(", ")),
  );
  const sendLogs = t(`${KEY}.sendLogs`, {
    defaultValue: "Open App diagnostic and press Send logs to share the details.",
  });
  return [...groups, sendLogs].join(". ");
}

function describeGroup(t: TFunction, outcome: HeadsetMicTestOutcome, methods: string): string {
  switch (outcome) {
    case "heard":
      return t(`${KEY}.heard`, { defaultValue: "Heard you: {{methods}}", methods });
    case "zeros":
      return t(`${KEY}.zeros`, { defaultValue: "Silent: {{methods}}", methods });
    case "no_data":
      return t(`${KEY}.noData`, { defaultValue: "No audio: {{methods}}", methods });
    case "phone_mic":
      return t(`${KEY}.phoneMic`, { defaultValue: "Used the phone mic: {{methods}}", methods });
    case "failed":
      return t(`${KEY}.methodFailed`, { defaultValue: "Failed: {{methods}}", methods });
    case "skipped":
      return t(`${KEY}.skipped`, { defaultValue: "Skipped: {{methods}}", methods });
  }
}
