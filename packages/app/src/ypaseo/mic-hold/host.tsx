// YPaseo fork: see YPASEO.md (microphone hold). The commands, in the command center and in M-x.
import { useMemo } from "react";
import Mic from "lucide-react-native/icons/mic";
import MicOff from "lucide-react-native/icons/mic-off";
import type { CommandCenterContribution } from "@/command-center/contributions";
import { getCommandCenterIcon } from "@/command-center/icon";
import { useCommandCenterActions } from "@/command-center/provider";
import { useToast } from "@/contexts/toast-api-context";
import { canHoldMicrophone, holdMicrophone, releaseMicrophone } from "./microphone";
import { useMicHoldPreferences, useMicHoldUntil } from "./preferences";

const KEYWORDS = ["microphone", "mic", "lock", "voice", "recording", "dictation", "headset"];

export const minutesText = (minutes: number) => (minutes === 1 ? "1 minute" : `${minutes} minutes`);

export function MicHoldHost() {
  const toast = useToast();
  const { afterRecording, minutes } = useMicHoldPreferences();
  const isHeld = useMicHoldUntil((state) => state.until !== null);
  const actions = useMemo<CommandCenterContribution[]>(() => {
    const entry = (
      id: string,
      rank: number,
      title: string,
      icon: typeof Mic,
      run: () => void,
    ): CommandCenterContribution => ({
      id,
      group: "settings",
      groupRank: 5,
      rank,
      visibility: "query",
      keywords: KEYWORDS,
      presentation: { kind: "action", title, icon: getCommandCenterIcon(icon) },
      run,
    });
    const time = minutesText(minutes);
    return [
      entry("hold", 7, `Keep the microphone open for ${time}`, Mic, () => {
        holdMicrophone().then(
          (until) => until && toast.show(`The microphone stays open for ${time}`),
          (error: unknown) =>
            toast.error(
              `The microphone did not open: ${error instanceof Error ? error.message : String(error)}`,
            ),
        );
      }),
      entry("release", 8, "Release the microphone", MicOff, () => {
        releaseMicrophone();
        toast.show(isHeld ? "The microphone is released" : "The microphone was not kept open");
      }),
      entry(
        "after-recording",
        9,
        afterRecording
          ? "Stop keeping the microphone open after recordings"
          : `Keep the microphone open for ${time} after each recording`,
        afterRecording ? MicOff : Mic,
        () => {
          useMicHoldPreferences.setState({ afterRecording: !afterRecording });
          if (afterRecording) releaseMicrophone();
          toast.show(
            afterRecording
              ? "The microphone closes after each recording"
              : `The microphone stays open for ${time} after each recording`,
          );
        },
      ),
    ];
  }, [afterRecording, isHeld, minutes, toast]);
  useCommandCenterActions({ sourceId: "mic-hold", enabled: canHoldMicrophone, actions });
  return null;
}
