// YPaseo fork: see YPASEO.md ("Prompt pill"). A prompt jump on native in two phases: the
// transcript stays still while the target loads, then a far target is placed behind a hidden
// list, so the reader never watches rows above it measure and push it around. A near target,
// whose geometry is already measured, lands directly and never flashes.

/** A measured row's height, or undefined while its height is still an estimate. */
export type MeasuredSize = (index: number) => number | undefined;

/**
 * Whether a jump can land without hiding: every row between the current top row and the target
 * is measured (so the target's position is real), and so is a viewport's worth of rows from the
 * target down (so the landed screen does not grow under the reader).
 */
export function isNearPromptJump(input: {
  rowCount: number;
  fromIndex: number | undefined;
  targetIndex: number;
  viewportHeight: number;
  sizeAt: MeasuredSize;
}): boolean {
  const { rowCount, fromIndex, targetIndex, viewportHeight, sizeAt } = input;
  if (fromIndex === undefined || targetIndex < 0 || targetIndex >= rowCount) return false;
  const first = Math.min(fromIndex, targetIndex);
  const last = Math.max(fromIndex, targetIndex);
  for (let index = first; index <= last; index += 1) {
    if (sizeAt(index) === undefined) return false;
  }
  let below = 0;
  for (let index = targetIndex; index < rowCount && below < viewportHeight; index += 1) {
    const size = sizeAt(index);
    if (size === undefined) return false;
    below += size;
  }
  return true;
}

export interface HiddenPlacementInput {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (frameId: number) => void;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  setHidden: (hidden: boolean) => void;
  /** Scroll the target to its landing line; resolves once the list has scrolled. */
  aim: () => Promise<unknown>;
  /** Target top minus its landing line; undefined while the target has no position. */
  landingError: () => number | undefined;
  /** The list sits at its end, so a target below the landing line cannot get any higher. */
  isAtEnd: () => boolean;
  /** Called once the placement ends, shown again, for any reason. */
  onEnd?: (reason: HiddenPlacementEnd) => void;
}

export type HiddenPlacementEnd = "settled" | "timeout" | "cancelled";

export interface HiddenPlacement {
  start: () => void;
  cancel: () => void;
  isActive: () => boolean;
}

export const HIDDEN_PLACEMENT_TIMEOUT_MS = 800;
export const HIDDEN_PLACEMENT_TOLERANCE_PX = 2;
const STABLE_FRAMES = 2;
// The hide has to commit before the first scroll paints.
const HIDE_FRAMES = 1;

/**
 * Hide, aim, then sample every frame: a landing within tolerance (or clamped at the end and not
 * moving) for 2 frames in a row shows the list again; otherwise it re-aims once the previous aim
 * has finished. The timeout always shows it again; `cancel` (a drag, a jump to the latest, the
 * pane going inactive, a newer jump, unmount) shows it at once.
 */
export function createHiddenPlacement(input: HiddenPlacementInput): HiddenPlacement {
  let active = false;
  let frameId: number | null = null;
  let timer: unknown = null;
  let aimInFlight = false;
  let stableFrames = 0;
  let previousError: number | undefined;
  let generation = 0;

  const end = (reason: HiddenPlacementEnd) => {
    if (!active) return;
    active = false;
    generation += 1;
    if (frameId !== null) input.cancelFrame(frameId);
    frameId = null;
    if (timer !== null) input.clearTimer(timer);
    timer = null;
    aimInFlight = false;
    input.setHidden(false);
    input.onEnd?.(reason);
  };

  const aim = () => {
    const aimGeneration = generation;
    aimInFlight = true;
    stableFrames = 0;
    previousError = undefined;
    const settle = () => {
      if (aimGeneration === generation) aimInFlight = false;
    };
    input.aim().then(settle, settle);
  };

  const isSettledSample = (error: number | undefined): boolean => {
    if (error === undefined) return false;
    if (Math.abs(error) <= HIDDEN_PLACEMENT_TOLERANCE_PX) return true;
    // A target near the end lands below its line every time; it is placed once it stops moving.
    return (
      error > 0 &&
      input.isAtEnd() &&
      previousError !== undefined &&
      Math.abs(error - previousError) <= HIDDEN_PLACEMENT_TOLERANCE_PX
    );
  };

  const sample = () => {
    frameId = null;
    if (!active) return;
    if (!aimInFlight) {
      const error = input.landingError();
      if (isSettledSample(error)) {
        stableFrames += 1;
        if (stableFrames >= STABLE_FRAMES) {
          end("settled");
          return;
        }
      } else if (
        error !== undefined &&
        Math.abs(error) > HIDDEN_PLACEMENT_TOLERANCE_PX &&
        !(error > 0 && input.isAtEnd())
      ) {
        aim();
      } else {
        stableFrames = 0;
      }
      previousError = error;
    }
    frameId = input.requestFrame(sample);
  };

  const afterHide = (framesLeft: number) => {
    frameId = null;
    if (!active) return;
    if (framesLeft > 0) {
      frameId = input.requestFrame(() => afterHide(framesLeft - 1));
      return;
    }
    aim();
    frameId = input.requestFrame(sample);
  };

  return {
    start() {
      end("cancelled");
      active = true;
      stableFrames = 0;
      previousError = undefined;
      input.setHidden(true);
      timer = input.setTimer(() => {
        timer = null;
        end("timeout");
      }, HIDDEN_PLACEMENT_TIMEOUT_MS);
      afterHide(HIDE_FRAMES);
    },
    cancel() {
      end("cancelled");
    },
    isActive() {
      return active;
    },
  };
}

export interface QuietLayoutWaitInput {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (frameId: number) => void;
  /** A summary of the geometry a jump depends on; undefined while the target has no position. */
  signature: () => string | undefined;
  onQuiet: () => void;
}

export const QUIET_LAYOUT_FRAMES = 2;
export const QUIET_LAYOUT_MAX_FRAMES = 12;

/**
 * Wait for the list to absorb its last data change before a jump aims. Rows just revealed or
 * merged above the reader move the scroll offset (the list keeps the visible rows still) in the
 * frames after the commit; a jump aimed meanwhile is compensated twice and lands a screen off.
 * Calls `onQuiet` once the signature holds for 2 frames, or after 12 frames whatever it says.
 * Returns a cancel function.
 */
export function waitForQuietLayout(input: QuietLayoutWaitInput): () => void {
  let frameId: number | null = null;
  let frames = 0;
  let quietFrames = 0;
  let previous = input.signature();
  const tick = () => {
    frameId = null;
    frames += 1;
    const current = input.signature();
    quietFrames = current !== undefined && current === previous ? quietFrames + 1 : 0;
    previous = current;
    if (quietFrames >= QUIET_LAYOUT_FRAMES || frames >= QUIET_LAYOUT_MAX_FRAMES) {
      input.onQuiet();
      return;
    }
    frameId = input.requestFrame(tick);
  };
  frameId = input.requestFrame(tick);
  return () => {
    if (frameId !== null) input.cancelFrame(frameId);
    frameId = null;
  };
}
