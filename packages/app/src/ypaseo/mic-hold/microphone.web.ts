// YPaseo fork: see YPASEO.md (microphone hold). The browser's side of hold.ts.
import { createMicHold } from "./hold";
import { useMicHoldPreferences, useMicHoldUntil } from "./preferences";

export const canHoldMicrophone = true;

const CHECK_MS = 5_000;

let openMicrophone: (() => Promise<MediaStream>) | null = null;
let listening = false;

const micHold = createMicHold<MediaStream>(
  {
    open: () =>
      openMicrophone?.() ?? Promise.reject(new Error("This browser cannot record audio.")),
    copy: (stream) => stream.clone(),
    close: (stream) => stream.getTracks().forEach((track) => track.stop()),
    isLive: (stream) => stream.getAudioTracks().some((track) => track.readyState === "live"),
    defaultMicrophone: async () => {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices.filter((device) => device.kind === "audioinput");
      const first = inputs.find((device) => device.deviceId === "default") ?? inputs[0];
      return first ? `${first.groupId} ${first.label}` : null;
    },
    now: () => Date.now(),
    repeat: (check) => {
      const timer = setInterval(check, CHECK_MS);
      return () => clearInterval(timer);
    },
    onChange: (until) => useMicHoldUntil.setState({ until }),
  },
  useMicHoldPreferences.getState,
);

/** The recorder opens its microphone here: a copy of the held one, or a new one by `open`. */
export async function microphoneForRecording(
  open: () => Promise<MediaStream>,
): Promise<MediaStream> {
  return micHold.take() ?? (await open());
}

/** How the recorder opens a microphone, so that a hold asks for the same kind. */
export function setMicrophoneOpener(open: () => Promise<MediaStream>): void {
  openMicrophone = open;
  if (listening || typeof navigator === "undefined") return;
  listening = true;
  navigator.mediaDevices?.addEventListener?.("devicechange", () => {
    void micHold.microphonesChanged();
  });
}

export const keepMicrophoneAfterRecording = micHold.afterRecording;

export const holdMicrophone = micHold.hold;

export const releaseMicrophone = micHold.release;
