import { type PermissionResponse } from "expo-modules-core";
import ExpoTwoWayAudioModule from "./ExpoTwoWayAudioModule";

export async function initialize() {
  return await ExpoTwoWayAudioModule.initialize();
}

export function playPCMData(audioData: Uint8Array) {
  return ExpoTwoWayAudioModule.playPCMData(audioData);
}

export function bypassVoiceProcessing(bypass: boolean) {
  return ExpoTwoWayAudioModule.bypassVoiceProcessing(bypass);
}

export function toggleRecording(val: boolean): boolean {
  return ExpoTwoWayAudioModule.toggleRecording(val);
}

/** Capture speech without treating another app's playback focus as a microphone failure. */
export function startDictation(): boolean {
  // COMPAT(dictationCapture): added after v0.11.2, remove after 2027-01-16 once
  // the native binary floor includes startDictation. Older OTA clients retain legacy capture.
  if (typeof ExpoTwoWayAudioModule.startDictation !== "function") {
    return ExpoTwoWayAudioModule.toggleRecording(true);
  }
  return ExpoTwoWayAudioModule.startDictation();
}

export async function startDictationAsync(useDeviceMicrophone: boolean): Promise<boolean> {
  // COMPAT(bluetoothDictationRoute): older binaries and iOS use the synchronous method.
  if (typeof ExpoTwoWayAudioModule.startDictationAsync !== "function") {
    return startDictation();
  }
  return ExpoTwoWayAudioModule.startDictationAsync(useDeviceMicrophone);
}

export function isRecording(): boolean {
  return ExpoTwoWayAudioModule.isRecording();
}

/**
 * Hand the OS audio session / audio focus back once nothing is being captured or played,
 * so other apps' audio can resume. Safe to call when already released.
 */
export function releaseAudioSession() {
  // COMPAT(releaseAudioSession): added in v0.2.6. An OTA JS update can land on an older
  // binary whose native module lacks this function, so probe the native object rather than
  // this wrapper (which always exists). Drop the guard once the binary floor is >= v0.2.6.
  if (typeof ExpoTwoWayAudioModule.releaseAudioSession !== "function") {
    return;
  }
  return ExpoTwoWayAudioModule.releaseAudioSession();
}

export function tearDown() {
  return ExpoTwoWayAudioModule.tearDown();
}

export function restart() {
  return ExpoTwoWayAudioModule.restart();
}

export async function getMicrophonePermissionsAsync(): Promise<PermissionResponse> {
  return ExpoTwoWayAudioModule.getMicrophonePermissionsAsync();
}

export async function requestMicrophonePermissionsAsync(): Promise<PermissionResponse> {
  return ExpoTwoWayAudioModule.requestMicrophonePermissionsAsync();
}

export function getMicrophoneModeIOS() {
  return ExpoTwoWayAudioModule.getMicrophoneModeIOS();
}

export function setMicrophoneModeIOS() {
  return ExpoTwoWayAudioModule.setMicrophoneModeIOS();
}

export function isPlaying(): boolean {
  return ExpoTwoWayAudioModule.isPlaying();
}

export function stopPlayback() {
  return ExpoTwoWayAudioModule.stopPlayback();
}

export function pausePlayback() {
  return ExpoTwoWayAudioModule.pausePlayback();
}

export function resumePlayback() {
  return ExpoTwoWayAudioModule.resumePlayback();
}

export type HeadsetMicTestOutcome =
  | "heard"
  | "zeros"
  | "no_data"
  | "phone_mic"
  | "failed"
  | "skipped";

/** One way of opening the headset microphone, measured for 2.5 s. */
export interface HeadsetMicTestResult {
  method: string;
  label: string;
  outcome: HeadsetMicTestOutcome;
  routeReady: boolean;
  routeMs: number;
  inputType: number | null;
  inputId: number | null;
  reads: number;
  bytes: number;
  expectedBytes: number;
  nonZeroSamples: number;
  peak: number;
  rms: number;
  firstNonZeroMs: number | null;
  scoStart: number | null;
  scoEnd: number | null;
  error: string | null;
}

export interface HeadsetMicTestReport {
  status: "ok" | "no_headset" | "busy" | "failed" | "unavailable" | "unsupported";
  results: HeadsetMicTestResult[];
}

/**
 * Android diagnostics: measure several ways of opening a Bluetooth headset microphone and log
 * one line per method. Refused while a capture or playback is active.
 */
export async function runHeadsetMicTestAsync(): Promise<HeadsetMicTestReport> {
  // COMPAT(headsetMicTest): Android only; older binaries and iOS lack it.
  if (typeof ExpoTwoWayAudioModule.runHeadsetMicTestAsync !== "function") {
    return { status: "unsupported", results: [] };
  }
  return ExpoTwoWayAudioModule.runHeadsetMicTestAsync();
}
