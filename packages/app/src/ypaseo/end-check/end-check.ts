// YPaseo fork: see YPASEO.md ("A chat that follows its end is at its end").

export interface EndCheck {
  /** The content or the list's placement changed: look again once things are quiet. */
  request(): void;
  /** Something still moves: a requested check waits for quiet frames from here on. */
  defer(): void;
  cancel(): void;
}

/**
 * Runs `check` once after `quietFrames` frames without another request or movement. The end pin
 * keeps a following chat at its end in the frame a row mounts; this looks after the few mounts the
 * pin cannot see, such as rows that land in the same commit as the pin itself.
 */
export function createEndCheck(input: {
  quietFrames: number;
  requestFrame: (callback: () => void) => number;
  cancelFrame: (handle: number) => void;
  check: () => void;
}): EndCheck {
  // Called on their own: the browser refuses its frame functions as methods of another object.
  const { requestFrame, cancelFrame } = input;
  let frame: number | null = null;
  let framesLeft = 0;

  const step = () => {
    framesLeft -= 1;
    if (framesLeft > 0) {
      frame = requestFrame(step);
      return;
    }
    frame = null;
    input.check();
  };

  return {
    request() {
      framesLeft = input.quietFrames;
      frame ??= requestFrame(step);
    },
    defer() {
      if (frame !== null) framesLeft = input.quietFrames;
    },
    cancel() {
      if (frame !== null) cancelFrame(frame);
      frame = null;
    },
  };
}

/**
 * Leaving the end always moves the offset up. A scroll event away from the end whose offset did not
 * move up reports content that grew below, such as a card that gets a line later. Read as scrolling
 * away, it stopped the chat from following.
 */
export function didContentGrowBelow(input: {
  isNearEnd: boolean;
  previousOffsetY: number;
  offsetY: number;
}): boolean {
  return !input.isNearEnd && input.offsetY >= input.previousOffsetY;
}
