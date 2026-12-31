export interface DictationAudioSourceConfig {
  onPcmSegment: (pcm16Base64: string) => void;
  /** YPaseo fork: see YPASEO.md. The loudest sample (16 bit) of a moment, before its segment ends. */
  onPeak?: (peak: number) => void;
  onError?: (error: Error) => void;
  onInterruption?: () => void;
}

export interface DictationAudioSource {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  volume: number;
  isPaused: boolean;
}
