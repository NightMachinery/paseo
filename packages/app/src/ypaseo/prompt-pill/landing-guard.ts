// YPaseo fork: see YPASEO.md ("Prompt pill"). After a prompt jump lands, rows can still change
// size: a code block or tool call above the target measuring late, a reveal merging above it.
// The list keeps the first visible row in place, and right after a landing that row is the end
// of the turn above, under the header; when it grows, the target is pushed down, off its line.
// The guard keeps the target on its line for a short while after the landing: any landing error
// that appears is corrected by scrolling by it.

export interface LandingGuardInput {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (frameId: number) => void;
  now: () => number;
  /** Target top minus its landing line; undefined while the target has no position. */
  landingError: (rowId: string) => number | undefined;
  /** The list sits at its end, so a target below the landing line cannot get any higher. */
  isAtEnd: () => boolean;
  /** Scroll by `delta`; resolves once the list has seen the new offset. */
  scrollBy: (delta: number) => Promise<unknown>;
  /** Changes when rows are added or removed (the row count). */
  dataVersion: () => number;
}

export interface LandingGuard {
  /** Guard `rowId` from now on, ending any earlier guard. */
  start: (rowId: string) => void;
  cancel: () => void;
  /** The guarded row, or null when no guard is on. */
  rowId: () => string | null;
}

export const LANDING_GUARD_MS = 1500;
export const LANDING_GUARD_TOLERANCE_PX = 2;
// Right after rows are added above (a reveal, older history loading), the list's positions run
// ahead of its scroll offset for a few frames and the error reads a whole screen or more; it
// clears by itself. The guard does not trust samples this soon after a row count change.
export const LANDING_GUARD_DATA_SETTLE_MS = 300;
// How long past the settle time a late row count change keeps the guard on.
const LANDING_GUARD_EXTEND_MS = 200;
// An error must hold for this many frames in a row (within the tolerance) before it is corrected.
const STABLE_FRAMES = 2;

/**
 * Samples the guarded row's landing error every frame until `LANDING_GUARD_MS` after `start`.
 * An error beyond 2 px that holds for 2 frames is corrected by scrolling by it, one correction at
 * a time, but not within 300 ms of a row count change; a target the end clamps below its line is
 * left there. `cancel` (a drag, a jump to the latest, a newer jump,
 * the pane going inactive, unmount) ends it at once.
 */
export function createLandingGuard(input: LandingGuardInput): LandingGuard {
  let rowId: string | null = null;
  let frameId: number | null = null;
  let endsAt = 0;
  let correcting = false;
  let generation = 0;
  let dataVersion = 0;
  let dataChangedAt = -Infinity;
  let previousError: number | undefined;
  let stableFrames = 0;

  const stop = () => {
    rowId = null;
    generation += 1;
    correcting = false;
    if (frameId !== null) input.cancelFrame(frameId);
    frameId = null;
  };

  const sample = () => {
    frameId = null;
    if (rowId === null) return;
    const now = input.now();
    if (now >= endsAt) {
      stop();
      return;
    }
    const version = input.dataVersion();
    if (version !== dataVersion) {
      dataVersion = version;
      dataChangedAt = now;
      // Rows changing late still get checked once they have settled.
      endsAt = Math.max(endsAt, now + LANDING_GUARD_DATA_SETTLE_MS + LANDING_GUARD_EXTEND_MS);
    }
    const error = correcting ? undefined : input.landingError(rowId);
    const held =
      error !== undefined &&
      previousError !== undefined &&
      Math.abs(error - previousError) <= LANDING_GUARD_TOLERANCE_PX;
    if (held) stableFrames += 1;
    else stableFrames = error === undefined ? 0 : 1;
    previousError = error;
    if (
      error !== undefined &&
      stableFrames >= STABLE_FRAMES &&
      now - dataChangedAt >= LANDING_GUARD_DATA_SETTLE_MS
    ) {
      const clampedByEnd = error > 0 && input.isAtEnd();
      if (Math.abs(error) > LANDING_GUARD_TOLERANCE_PX && !clampedByEnd) {
        const correctionGeneration = generation;
        correcting = true;
        const settle = () => {
          if (correctionGeneration === generation) correcting = false;
        };
        stableFrames = 0;
        previousError = undefined;
        input.scrollBy(error).then(settle, settle);
      }
    }
    frameId = input.requestFrame(sample);
  };

  return {
    start(nextRowId) {
      stop();
      rowId = nextRowId;
      endsAt = input.now() + LANDING_GUARD_MS;
      dataVersion = input.dataVersion();
      dataChangedAt = -Infinity;
      previousError = undefined;
      stableFrames = 0;
      sample();
    },
    cancel: stop,
    rowId: () => rowId,
  };
}
