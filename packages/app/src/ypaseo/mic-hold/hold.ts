// YPaseo fork: see YPASEO.md (microphone hold). Opening a microphone takes time, most of all a
// Bluetooth headset's, which has to change over first. The hold keeps one open between recordings,
// and a recording that starts meanwhile takes a copy of it. It always ends by itself.

export interface MicHoldDeps<Stream> {
  open(): Promise<Stream>;
  copy(stream: Stream): Stream;
  close(stream: Stream): void;
  isLive(stream: Stream): boolean;
  /** Names the microphone the system would open now. */
  defaultMicrophone(): Promise<string | null>;
  now(): number;
  /** Runs the check again and again until it is stopped. */
  repeat(check: () => void): () => void;
  /** When the hold ends, or null once it has. */
  onChange(until: number | null): void;
}

export interface HoldPreferences {
  afterRecording: boolean;
  minutes: number;
}

export function createMicHold<Stream>(
  deps: MicHoldDeps<Stream>,
  preferences: () => HoldPreferences,
) {
  let held: { stream: Stream; until: number; microphone: string | null } | null = null;
  let stopChecking: (() => void) | null = null;
  // Each change of mind outdates what is still being opened.
  let turn = 0;
  let releasedAt = -Infinity;

  function drop(): void {
    turn += 1;
    stopChecking?.();
    stopChecking = null;
    if (!held) return;
    deps.close(held.stream);
    held = null;
    deps.onChange(null);
  }

  // The clock decides, not a timer's length: timers stand still while the computer sleeps.
  function check(): void {
    if (held && (deps.now() >= held.until || !deps.isLive(held.stream))) drop();
  }

  function keep(stream: Stream): number {
    drop();
    const until = deps.now() + preferences().minutes * 60_000;
    const current = { stream, until, microphone: null as string | null };
    held = current;
    stopChecking = deps.repeat(check);
    deps.onChange(until);
    void deps.defaultMicrophone().then(
      (microphone) => (current.microphone = microphone),
      () => undefined,
    );
    return until;
  }

  async function openAndKeep(): Promise<number | null> {
    turn += 1;
    const mine = turn;
    const stream = await deps.open();
    if (mine !== turn) {
      deps.close(stream);
      return null;
    }
    return keep(stream);
  }

  return {
    /** A copy of the held microphone for a recording, if one is held. */
    take(): Stream | null {
      check();
      return held ? deps.copy(held.stream) : null;
    },

    /** Opens the microphone now, or starts the time again. Null if it was released meanwhile. */
    async hold(): Promise<number | null> {
      check();
      return held ? keep(deps.copy(held.stream)) : openAndKeep();
    },

    /** Also for the recording that is running: nothing stays open after it. */
    release(): void {
      releasedAt = deps.now();
      drop();
    },

    /** Called while the recording's own stream is still open, so that the device never closes. */
    afterRecording(stream: Stream, startedAt: number): void {
      check();
      if (!held && (!preferences().afterRecording || releasedAt >= startedAt)) return;
      if (deps.isLive(stream)) keep(deps.copy(stream));
    },

    /** A headset came or went: the hold moves to the microphone the system uses now. */
    async microphonesChanged(): Promise<void> {
      check();
      const before = held;
      if (!before) return;
      const microphone = await deps.defaultMicrophone().catch(() => null);
      if (held !== before || microphone === before.microphone) return;
      const until = before.until;
      drop();
      await openAndKeep().catch(() => null);
      if (held) {
        (held as { until: number }).until = until;
        deps.onChange(until);
      }
    },
  };
}
