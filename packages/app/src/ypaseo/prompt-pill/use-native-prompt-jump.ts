// YPaseo fork: see YPASEO.md ("Prompt pill"). The native transcript's half of prompt
// navigation: scroll a message to the top of the viewport, and report the row under the top
// so the Chat Outline knows which prompt is being read. Upstream measures both only on web.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { LegendListRef } from "@legendapp/list/react-native";
import type { ScrollView } from "react-native";
import { useStableEvent } from "@/hooks/use-stable-event";
import { PROMPT_JUMP_TOP_INSET_PX } from "@/agent-stream/prompt-jump-settle";
import { getStreamItemMessageId, type StreamItem } from "@/types/stream";
import { readingRowIndex } from "./reading-row";
import {
  createHiddenPlacement,
  isNearPromptJump,
  waitForQuietLayout,
  type HiddenPlacementEnd,
} from "./hidden-placement";
import { createLandingGuard } from "./landing-guard";
import type { RowPlace } from "../reading-place/store";

// Following the end mounts an end pin that holds the content end still. A jump detaches first,
// and scrolls once the commit that removes the pin has landed.
const DETACH_SETTLE_FRAMES = 2;
// Rows above a far target may still carry estimated sizes when the jump lands; once they measure,
// the target moves. The jump re-aims after the layout settles, at most this many times.
const SETTLE_ATTEMPTS = 3;
const SETTLE_FRAMES = 2;
const LANDING_TOLERANCE_PX = 2;
const END_TOLERANCE_PX = 1;
// A native scroll reaches LegendList's state within a frame or two; never wait longer than this.
const SCROLL_BY_MAX_FRAMES = 6;
// The reading line sits this far below the visible top: past the jump's landing inset, so the
// landed prompt (and not the end of the turn above it, whose bottom is the prompt's top) is the
// row being read, with half the inset to spare for a landing a few pixels off.
const READING_LINE_PX = PROMPT_JUMP_TOP_INSET_PX + PROMPT_JUMP_TOP_INSET_PX / 2;

export interface NativePromptJumpInput {
  listRef: RefObject<LegendListRef | null>;
  rows: readonly StreamItem[];
  isActive: boolean;
  /** Height of the overlay over the top of the list (the pane header); rows under it are hidden. */
  topOverlayInset: number;
  isFollowingEnd: () => boolean;
  detach: () => void;
  /** Called before the programmatic scroll so the viewport treats it as its own. */
  onBeforeScroll: () => void;
  onReadingPositionChange: ((rowId: string | null) => void) | undefined;
  /** A far jump hides the transcript's rows while it places the target (see hidden-placement). */
  onHiddenChange: (hidden: boolean) => void;
}

export interface NativePromptJump {
  scrollToMessage: (messageId: string) => void;
  /** Report the row under the reading line; call after scrolls and layout changes. */
  reportReadingPosition: () => void;
  /** The reader took the list (a drag began): a landed jump stops naming the row being read. */
  releaseJumpHold: () => void;
  /** Puts a row back where it was read ("Reading place" in YPASEO.md), as a jump does. */
  scrollToPlace: (place: RowPlace) => void;
  /** Keeps a row the list started at in place while the rows around it measure. */
  guardPlace: (place: RowPlace) => void;
  /** How far a row is below a place, from the top of the viewport; undefined before it is placed. */
  placeError: (place: RowPlace) => number | undefined;
  /** Where the running jump puts its row; null when none is on its way. */
  landingPlace: () => RowPlace | null;
}

export function useNativePromptJump(input: NativePromptJumpInput): NativePromptJump {
  const { listRef, rows, isActive, topOverlayInset, onReadingPositionChange } = input;
  const frameRef = useRef<number | null>(null);
  const lastReportedRowIdRef = useRef<string | null | undefined>(undefined);
  // The row a jump landed on. Until the reader drags, it is the row being read, whatever the
  // geometry says while rows above it measure: the counter then names the prompt the arrow went
  // to, and the next arrow steps from it.
  const jumpHoldRowIdRef = useRef<string | null>(null);
  // Set when the row goes back to where it was read, and not to a prompt's landing line.
  const placeOffsetRef = useRef<number | null>(null);
  /** The distance from the top of the viewport to where the row's top lands. */
  const landingInset = () =>
    placeOffsetRef.current === null
      ? topOverlayInset + PROMPT_JUMP_TOP_INSET_PX
      : -placeOffsetRef.current;

  // The wait for the list to absorb a reveal or merge before a jump aims.
  const cancelQuietWaitRef = useRef<(() => void) | null>(null);
  const isLandingRef = useRef(false);
  const cancelPendingFrame = () => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  };
  /** Stop whatever a jump has queued: its frames, its wait for a quiet layout, its landing. */
  const cancelFrame = () => {
    cancelPendingFrame();
    cancelQuietWaitRef.current?.();
    cancelQuietWaitRef.current = null;
    isLandingRef.current = false;
  };

  const publishRow = (rowId: string | null) => {
    if (!onReadingPositionChange || rowId === lastReportedRowIdRef.current) return;
    lastReportedRowIdRef.current = rowId;
    onReadingPositionChange(rowId);
  };

  const releaseJumpHold = useStableEvent(() => {
    placement.cancel();
    landingGuard.cancel();
    if (jumpHoldRowIdRef.current === null) return;
    jumpHoldRowIdRef.current = null;
    cancelFrame();
  });

  // The jump puts the message's top this far below the visible top, the web viewport's landing
  // inset; the reading line sits half of it lower than the visible top, so the landed message,
  // and not the end of the turn above it, is the row being read. Positions are LegendList's item
  // space (without the header and padding above the rows), which the visible anchor reads in.
  const reportReadingPosition = useStableEvent(() => {
    // A jump already named its target. Until it lands (the end pin detaching, the list absorbing a
    // reveal, a hidden placement) the scrolls it passes through are not reading.
    // The landing guard holds the target on its line too, through any layout it corrects.
    if (
      !onReadingPositionChange ||
      !isActive ||
      isLandingRef.current ||
      placement.isActive() ||
      (landingGuard.rowId() !== null && placeOffsetRef.current === null)
    ) {
      return;
    }
    const list = listRef.current;
    const anchor = list?.anchorVisibleContent({ hold: false });
    if (!list || !anchor) return;
    const state = list.getState();
    const anchorTop: number | undefined = state.positionByKey(anchor.key);
    if (anchorTop === undefined) return;
    const readingLine = anchorTop + anchor.offset + topOverlayInset + READING_LINE_PX;
    const index = readingRowIndex(
      rows.length,
      (rowIndex) => {
        const top: number | undefined = state.positionAtIndex(rowIndex);
        if (top === undefined) return undefined;
        const height: number | undefined = state.sizeAtIndex(rowIndex);
        if (height !== undefined) return { top, height };
        // Not measured yet: rows are contiguous, so it ends where the next one starts.
        const nextTop: number | undefined = state.positionAtIndex(rowIndex + 1);
        return nextTop === undefined ? undefined : { top, height: Math.max(0, nextTop - top) };
      },
      readingLine,
    );
    publishRow(index === null ? null : (rows[index]?.id ?? null));
  });

  /** How far the row's top sits from where a jump lands it; undefined before it is placed. */
  const landingError = (rowId: string) => distanceBelow(rowId, landingInset());
  const distanceBelow = (rowId: string, inset: number): number | undefined => {
    const list = listRef.current;
    const anchor = list?.anchorVisibleContent({ hold: false });
    if (!list || !anchor) return undefined;
    const state = list.getState();
    const anchorTop: number | undefined = state.positionByKey(anchor.key);
    const rowTop: number | undefined = state.positionByKey(rowId);
    if (anchorTop === undefined || rowTop === undefined) return undefined;
    const viewportTop = anchorTop + anchor.offset;
    return rowTop - (viewportTop + inset);
  };

  const afterFrames = (frames: number, run: () => void) => {
    cancelPendingFrame();
    let framesLeft = frames;
    const tick = () => {
      framesLeft -= 1;
      if (framesLeft > 0) {
        frameRef.current = requestAnimationFrame(tick);
        return;
      }
      frameRef.current = null;
      run();
    };
    frameRef.current = requestAnimationFrame(tick);
  };

  const aimAt = (list: LegendListRef, rowId: string): Promise<void> => {
    input.onBeforeScroll();
    list.cancelScroll();
    return list.scrollToKey({
      key: rowId,
      animated: false,
      viewPosition: 0,
      viewOffset: landingInset(),
    });
  };

  // Once the target has a measured place, the landing error is the exact distance to move. The
  // native scroll view moves by it directly: LegendList's keyed scroll re-targets through its own
  // position keeping, and right after a reveal it landed a screen off before settling (a visible
  // hop). Resolves once the list has seen the new offset, so the next sample is not stale.
  const scrollBy = (list: LegendListRef, delta: number): Promise<void> => {
    input.onBeforeScroll();
    list.cancelScroll();
    const target = Math.max(0, list.getState().scroll + delta);
    (list.getNativeScrollRef() as ScrollView | undefined)?.scrollTo({ y: target, animated: false });
    return new Promise((resolve) => {
      let frames = 0;
      const check = () => {
        frames += 1;
        const current = listRef.current?.getState().scroll;
        if (
          frames >= SCROLL_BY_MAX_FRAMES ||
          current === undefined ||
          Math.abs(current - target) < 1
        ) {
          resolve();
          return;
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });
  };

  // A far jump: hide the rows, aim and re-aim until the landing holds, then show them. The first
  // aim is keyed (the target may not be rendered yet); corrections move by the measured error.
  const farAimsRef = useRef(0);
  const aimHeldRow = useStableEvent(async (): Promise<void> => {
    const list = listRef.current;
    const rowId = jumpHoldRowIdRef.current;
    if (!list || !isActive || rowId === null) return;
    const error = landingError(rowId);
    farAimsRef.current += 1;
    if (farAimsRef.current > 1 && error !== undefined) {
      await scrollBy(list, error);
      return;
    }
    await aimAt(list, rowId);
  });
  const heldRowLandingError = useStableEvent((): number | undefined => {
    const rowId = jumpHoldRowIdRef.current;
    return rowId === null ? undefined : landingError(rowId);
  });
  const isListAtEnd = useStableEvent(
    () => (listRef.current?.getState().distanceFromEnd ?? 0) <= END_TOLERANCE_PX,
  );
  const guardLandingError = useStableEvent((rowId: string) => landingError(rowId));
  const guardScrollBy = useStableEvent((delta: number): Promise<void> => {
    const list = listRef.current;
    return list && isActive ? scrollBy(list, delta) : Promise.resolve();
  });
  const guardDataVersion = useStableEvent(() => listRef.current?.getState().data.length ?? 0);
  const [landingGuard] = useState(() =>
    createLandingGuard({
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (frameId) => cancelAnimationFrame(frameId),
      now: () => performance.now(),
      landingError: guardLandingError,
      isAtEnd: isListAtEnd,
      scrollBy: guardScrollBy,
      dataVersion: guardDataVersion,
    }),
  );
  /** The jump has landed (or stopped trying): guard the target on its line from here. */
  const guardLanding = useStableEvent((rowId: string) => {
    if (!isActive || jumpHoldRowIdRef.current !== rowId) return;
    landingGuard.start(rowId);
  });
  const onPlacementEnd = useStableEvent((reason: HiddenPlacementEnd) => {
    const rowId = jumpHoldRowIdRef.current;
    // A cancel is a drag, a jump to the latest, a newer jump or the pane going inactive.
    if (reason !== "cancelled" && rowId !== null) guardLanding(rowId);
  });
  const setHidden = useStableEvent((hidden: boolean) => input.onHiddenChange(hidden));
  const [placement] = useState(() =>
    createHiddenPlacement({
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (frameId) => cancelAnimationFrame(frameId),
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      setHidden,
      aim: aimHeldRow,
      landingError: heldRowLandingError,
      isAtEnd: isListAtEnd,
      onEnd: onPlacementEnd,
    }),
  );

  useEffect(
    () => () => {
      cancelFrame();
      placement.cancel();
      landingGuard.cancel();
    },
    [placement, landingGuard],
  );

  useEffect(() => {
    if (isActive) return;
    cancelFrame();
    placement.cancel();
    landingGuard.cancel();
  }, [isActive, placement, landingGuard]);

  /** The geometry a jump depends on: undefined until the target has a position. */
  const layoutSignature = (rowId: string): string | undefined => {
    const list = listRef.current;
    if (!list) return undefined;
    const state = list.getState();
    const targetTop: number | undefined = state.positionByKey(rowId);
    if (targetTop === undefined) return undefined;
    const anchor = list.anchorVisibleContent({ hold: false });
    return [
      state.data.length,
      Math.round(targetTop),
      Math.round(state.scroll),
      anchor?.key ?? "",
      Math.round(anchor?.offset ?? 0),
    ].join(":");
  };

  /** Whether the target and the screen around it are measured, so it can land in view. */
  const isNearJump = (rowId: string): boolean => {
    const list = listRef.current;
    if (!list) return false;
    const state = list.getState();
    const targetIndex = state.indexByKey(rowId);
    if (targetIndex === undefined) return false;
    const anchor = list.anchorVisibleContent({ hold: false });
    return isNearPromptJump({
      rowCount: state.data.length,
      fromIndex: anchor ? state.indexByKey(anchor.key) : undefined,
      targetIndex,
      viewportHeight: state.scrollLength,
      sizeAt: (index) => state.sizeAtIndex(index),
    });
  };

  // A near jump: everything it crosses is measured, so it moves by the landing error, and checks
  // again once the list has seen the move.
  const landNear = useStableEvent((rowId: string, attemptsLeft: number) => {
    const list = listRef.current;
    // A drag, a jump to the latest or a newer jump took over, or the pane went inactive.
    if (!list || !isActive || jumpHoldRowIdRef.current !== rowId) return;
    const error = landingError(rowId);
    if (error === undefined) {
      scrollToRow(rowId, attemptsLeft);
      return;
    }
    // Landed, or out of attempts (the guard keeps correcting), or clamped by the end: a target near
    // the end cannot reach the landing line.
    if (
      Math.abs(error) <= LANDING_TOLERANCE_PX ||
      attemptsLeft <= 0 ||
      (error > 0 && list.getState().distanceFromEnd <= END_TOLERANCE_PX)
    ) {
      guardLanding(rowId);
      return;
    }
    void scrollBy(list, error).then(() => landNear(rowId, attemptsLeft - 1));
  });

  const scrollToRow = useStableEvent((rowId: string, attemptsLeft: number) => {
    const list = listRef.current;
    // A drag, a jump to the latest or a newer jump took over, or the pane went inactive.
    if (!list || !isActive || jumpHoldRowIdRef.current !== rowId) return;
    void aimAt(list, rowId)
      .then(() => {
        if (jumpHoldRowIdRef.current !== rowId) return undefined;
        if (attemptsLeft <= 0) {
          guardLanding(rowId);
          return undefined;
        }
        afterFrames(SETTLE_FRAMES, () => {
          const error = landingError(rowId);
          // A target near the end cannot reach the landing line; the end clamps it every time.
          if (error === undefined || Math.abs(error) <= LANDING_TOLERANCE_PX) {
            guardLanding(rowId);
            return;
          }
          scrollToRow(rowId, attemptsLeft - 1);
        });
        return undefined;
      })
      .catch(() => undefined);
  });

  const jumpTo = useStableEvent((row: StreamItem | undefined, placeOffset: number | null) => {
    if (!isActive || !row) return;
    cancelFrame();
    placement.cancel();
    landingGuard.cancel();
    jumpHoldRowIdRef.current = row.id;
    placeOffsetRef.current = placeOffset;
    if (placeOffset === null) publishRow(row.id);
    isLandingRef.current = true;
    // Load first, then navigate: rows the jump just revealed or merged above the reader move the
    // offset for a few frames after their commit, so the jump aims once the layout is quiet. A near
    // target lands in view; a far one is placed behind hidden rows.
    const land = () => {
      cancelQuietWaitRef.current = null;
      isLandingRef.current = false;
      if (jumpHoldRowIdRef.current !== row.id) return;
      const near = isNearJump(row.id);
      if (near) {
        landNear(row.id, SETTLE_ATTEMPTS);
        return;
      }
      farAimsRef.current = 0;
      placement.start();
    };
    const landWhenQuiet = () => {
      cancelQuietWaitRef.current = waitForQuietLayout({
        requestFrame: (callback) => requestAnimationFrame(callback),
        cancelFrame: (frameId) => cancelAnimationFrame(frameId),
        signature: () => layoutSignature(row.id),
        onQuiet: land,
      });
    };
    if (!input.isFollowingEnd()) {
      landWhenQuiet();
      return;
    }
    input.detach();
    afterFrames(DETACH_SETTLE_FRAMES, landWhenQuiet);
  });

  const scrollToMessage = useStableEvent((messageId: string) => {
    // An assistant message spans several rows; the first is its top. A prompt is one row.
    jumpTo(
      rows.find((item) => getStreamItemMessageId(item) === messageId),
      null,
    );
  });

  const scrollToPlace = useStableEvent(({ rowId, offset }: RowPlace) => {
    jumpTo(
      rows.find((item) => item.id === rowId),
      offset,
    );
  });

  const guardPlace = useStableEvent(({ rowId, offset }: RowPlace) => {
    jumpHoldRowIdRef.current = rowId;
    placeOffsetRef.current = offset;
    guardLanding(rowId);
  });

  const placeError = useStableEvent(({ rowId, offset }: RowPlace) => distanceBelow(rowId, -offset));

  const landingPlace = useStableEvent((): RowPlace | null => {
    const rowId = jumpHoldRowIdRef.current;
    const isLanding = isLandingRef.current || placement.isActive() || landingGuard.rowId() !== null;
    return rowId !== null && isLanding ? { rowId, offset: -landingInset() } : null;
  });

  return {
    scrollToMessage,
    reportReadingPosition,
    releaseJumpHold,
    scrollToPlace,
    guardPlace,
    placeError,
    landingPlace,
  };
}
