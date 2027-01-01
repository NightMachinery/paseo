// YPaseo fork: see YPASEO.md (microphone hold). Settings, Voice, Dictation, on this device.
import { useCallback } from "react";
import { SettingsRow, SettingsSwitch } from "@/components/settings";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { canHoldMicrophone, releaseMicrophone } from "./microphone";
import { HOLD_MINUTES, useMicHoldPreferences } from "./preferences";

const OPTIONS = HOLD_MINUTES.map((minutes) => ({ value: `${minutes}`, label: `${minutes} min` }));

const setMinutes = (value: string) => useMicHoldPreferences.setState({ minutes: Number(value) });

export function MicHoldSettings() {
  const { afterRecording, minutes } = useMicHoldPreferences();
  const setAfterRecording = useCallback((on: boolean) => {
    useMicHoldPreferences.setState({ afterRecording: on });
    if (!on) releaseMicrophone();
  }, []);
  if (!canHoldMicrophone) return null;
  return (
    <>
      <SettingsSwitch
        label="Keep the microphone open after a recording"
        hint="The next recording then starts at once. Until the microphone closes, a Bluetooth headset plays music in call quality, and the system shows that the microphone is in use."
        value={afterRecording}
        onValueChange={setAfterRecording}
      />
      <SettingsRow
        label="Keep it open for"
        hint="Also for the command that opens it. Each recording starts the time again."
      >
        <SegmentedControl
          value={`${minutes}`}
          onValueChange={setMinutes}
          options={OPTIONS}
          testID="mic-hold-minutes"
        />
      </SettingsRow>
    </>
  );
}
