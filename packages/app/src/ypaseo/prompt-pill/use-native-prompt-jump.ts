// YPaseo fork: see YPASEO.md ("Prompt pill"). The native transcript's half of prompt
// navigation: scroll a message to the top of the viewport, and report the row under the top
// so the Chat Outline knows which prompt is being read. Upstream measures both only on web.
import { useEffect, useRef, type RefObject } from "react";
import type { LegendListRef } from "@legendapp/list/react-native";
import { useStableEvent } from "@/hooks/use-stable-event";
import { PROMPT_JUMP_TOP_INSET_PX } from "@/agent-stream/prompt-jump-settle";
import { getStreamItemMessageId, type StreamItem } from "@/types/stream";
import { readingRowIndex } from "./reading-row";

// Following the end mounts an end pin that holds the content end still. A jump detaches first,
// and scrolls once the commit that removes the pin has landed.
const DETACH_SETTLE_FRAMES = 2;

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
}

export interface NativePromptJump {
  scrollToMessage: (messageId: string) => void;
  /** Report the row under the reading line; call after scrolls and layout changes. */
  reportReadingPosition: () => void;
}

export function useNativePromptJump(input: NativePromptJumpInput): NativePromptJump {
  const { listRef, rows, isActive, topOverlayInset, onReadingPositionChange } = input;
  const frameRef = useRef<number | null>(null);
  const lastReportedRowIdRef = useRef<string | null | undefined>(undefined);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  // The jump puts the message's top this far below the visible top, the web viewport's landing
  // inset; the reading line sits half of it lower than the visible top, so the landed message,
  // and not the end of the turn above it, is the row being read. Positions are LegendList's item
  // space (without the header and padding above the rows), which the visible anchor reads in.
  const reportReadingPosition = useStableEvent(() => {
    if (!onReadingPositionChange || !isActive) return;
    const list = listRef.current;
    const anchor = list?.anchorVisibleContent({ hold: false });
    if (!list || !anchor) return;
    const state = list.getState();
    const anchorTop: number | undefined = state.positionByKey(anchor.key);
    if (anchorTop === undefined) return;
    const readingLine = anchorTop + anchor.offset + topOverlayInset + PROMPT_JUMP_TOP_INSET_PX / 2;
    const index = readingRowIndex(
      rows.length,
      (rowIndex) => {
        const top: number | undefined = state.positionAtIndex(rowIndex);
        if (top === undefined) return undefined;
        const height: number | undefined = state.sizeAtIndex(rowIndex);
        return { top, height: height ?? 0 };
      },
      readingLine,
    );
    const rowId = index === null ? null : (rows[index]?.id ?? null);
    if (rowId === lastReportedRowIdRef.current) return;
    lastReportedRowIdRef.current = rowId;
    onReadingPositionChange(rowId);
  });

  const scrollToRow = useStableEvent((rowId: string) => {
    const list = listRef.current;
    if (!list) return;
    input.onBeforeScroll();
    list.cancelScroll();
    void list.scrollToKey({
      key: rowId,
      animated: false,
      viewPosition: 0,
      viewOffset: topOverlayInset + PROMPT_JUMP_TOP_INSET_PX,
    });
  });

  const scrollToMessage = useStableEvent((messageId: string) => {
    if (!isActive) return;
    // An assistant message spans several rows; the first is its top. A prompt is one row.
    const row = rows.find((item) => getStreamItemMessageId(item) === messageId);
    if (!row) return;
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (!input.isFollowingEnd()) {
      scrollToRow(row.id);
      return;
    }
    input.detach();
    let framesLeft = DETACH_SETTLE_FRAMES;
    const tick = () => {
      framesLeft -= 1;
      if (framesLeft > 0) {
        frameRef.current = requestAnimationFrame(tick);
        return;
      }
      frameRef.current = null;
      scrollToRow(row.id);
    };
    frameRef.current = requestAnimationFrame(tick);
  });

  return { scrollToMessage, reportReadingPosition };
}
