// YPaseo fork: see YPASEO.md (microphone hold). Web and desktop only: on a phone an open
// microphone holds the audio focus, which would silence other apps the whole time.
export const canHoldMicrophone: boolean = false;

export async function microphoneForRecording(
  open: () => Promise<MediaStream>,
): Promise<MediaStream> {
  return open();
}

export function setMicrophoneOpener(_open: () => Promise<MediaStream>): void {}

export function keepMicrophoneAfterRecording(_stream: MediaStream, _startedAt: number): void {}

export async function holdMicrophone(): Promise<number | null> {
  return null;
}

export function releaseMicrophone(): void {}
