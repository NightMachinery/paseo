import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";
import { getStreamItemMessageId, type StreamItem } from "@/types/stream";
import { createPromptJumpSettleController, PROMPT_JUMP_TOP_INSET_PX } from "./prompt-jump-settle";
import type { ScrollToMessageOccurrence } from "./strategy";
import type { RowPlace } from "@/ypaseo/reading-place/store"; // YPaseo fork: see YPASEO.md

interface UseScrollToMessageInput {
  active: boolean;
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  rowVirtualizer: Virtualizer<HTMLElement, Element>;
  historyVirtualized: readonly StreamItem[];
  cancelPendingStickToBottom: () => void;
  setFollowOutput: (value: boolean) => boolean;
  onNearBottomChange: (value: boolean) => void;
  /** The jump has landed, and nothing holds the position any more. Must be stable. */
  onSettled: () => void; // YPaseo fork: see YPASEO.md
}

const SCROLL_AFFECTING_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "End",
  "Home",
  "PageDown",
  "PageUp",
  " ",
]);

export function useScrollToMessage({
  active,
  scrollContainerRef,
  rowVirtualizer,
  historyVirtualized,
  cancelPendingStickToBottom,
  setFollowOutput,
  onNearBottomChange,
  onSettled,
}: UseScrollToMessageInput) {
  const occurrenceRef = useRef<ScrollToMessageOccurrence | undefined>(undefined);
  const removeAbortListener = useRef<(() => void) | null>(null);
  const settleController = useMemo(() => {
    const controller = createPromptJumpSettleController({
      viewport: {
        findTargetTop(messageId) {
          const occurrence = occurrenceRef.current;
          if (occurrence?.signal.aborted) return null;
          if (occurrence) return occurrence.targetTop();
          // Every row of an assistant message carries the message id; the first one
          // is the message's top.
          const target = scrollContainerRef.current?.querySelector<HTMLElement>(
            `[data-message-id="${CSS.escape(messageId)}"]`,
          );
          return target ? target.getBoundingClientRect().top : null;
        },
        getContainerTop() {
          return scrollContainerRef.current?.getBoundingClientRect().top ?? 0;
        },
        getScrollMetrics() {
          const container = scrollContainerRef.current;
          return {
            clientHeight: container?.clientHeight ?? 0,
            scrollHeight: container?.scrollHeight ?? 0,
            scrollTop: container?.scrollTop ?? 0,
          };
        },
        setScrollTop(scrollTop) {
          const container = scrollContainerRef.current;
          if (container) container.scrollTop = scrollTop;
        },
        subscribeToUserIntent(listener) {
          const container = scrollContainerRef.current;
          if (!container) return () => undefined;
          const handleKeyDown = (event: KeyboardEvent) => {
            if (SCROLL_AFFECTING_KEYS.has(event.key)) listener();
          };
          container.addEventListener("wheel", listener, { passive: true });
          container.addEventListener("touchstart", listener, { passive: true });
          container.addEventListener("keydown", handleKeyDown, { passive: true });
          return () => {
            container.removeEventListener("wheel", listener);
            container.removeEventListener("touchstart", listener);
            container.removeEventListener("keydown", handleKeyDown);
          };
        },
      },
      // YPaseo fork: see YPASEO.md ("Reading place"). Rows above can still grow after a landing.
      requestFrame: (callback) =>
        window.requestAnimationFrame(() => {
          callback();
          if (!controller.isActive()) onSettled();
        }),
      cancelFrame: (frameId) => window.cancelAnimationFrame(frameId),
    });
    return controller;
  }, [onSettled, scrollContainerRef]);

  useEffect(
    () => () => {
      removeAbortListener.current?.();
      settleController.cancel();
    },
    [settleController],
  );
  useLayoutEffect(() => {
    if (!active) {
      settleController.cancel();
    }
  }, [active, settleController]);

  const scrollToMessage = useCallback(
    (messageId: string, occurrence?: ScrollToMessageOccurrence) => {
      occurrenceRef.current = occurrence;
      removeAbortListener.current?.();
      const cancel = () => settleController.cancel();
      occurrence?.signal.addEventListener("abort", cancel, { once: true });
      removeAbortListener.current = () => occurrence?.signal.removeEventListener("abort", cancel);
      if (!active) return;
      const container = scrollContainerRef.current;
      if (!container) return;
      cancelPendingStickToBottom();
      setFollowOutput(false);

      const mounted = container.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(messageId)}"]`,
      );
      if (mounted) {
        const delta =
          mounted.getBoundingClientRect().top -
          container.getBoundingClientRect().top -
          PROMPT_JUMP_TOP_INSET_PX;
        container.scrollTop += delta;
        settleController.start(messageId);
        onNearBottomChange(false);
        return;
      }

      const index = historyVirtualized.findIndex(
        (item) => getStreamItemMessageId(item) === messageId,
      );
      if (index >= 0) {
        rowVirtualizer.scrollToIndex(index, { align: "start" });
        settleController.start(messageId);
        onNearBottomChange(false);
      }
    },
    [
      active,
      cancelPendingStickToBottom,
      historyVirtualized,
      onNearBottomChange,
      rowVirtualizer,
      scrollContainerRef,
      settleController,
      setFollowOutput,
    ],
  );

  // YPaseo fork: see YPASEO.md ("Reading place"). The same landing for one row, at its old offset.
  const scrollToPlace = useCallback(
    ({ rowId, offset }: RowPlace) => {
      removeAbortListener.current?.();
      const container = scrollContainerRef.current;
      if (!active || !container) return;
      cancelPendingStickToBottom();
      setFollowOutput(false);
      const rowTop = () =>
        container
          .querySelector<HTMLElement>(`[data-history-row-id="${CSS.escape(rowId)}"]`)
          ?.getBoundingClientRect().top ?? null;
      const top = rowTop();
      if (top === null) {
        const index = historyVirtualized.findIndex((item) => item.id === rowId);
        if (index < 0) return;
        rowVirtualizer.scrollToIndex(index, { align: "start" });
      } else {
        container.scrollTop += top - container.getBoundingClientRect().top + offset;
      }
      occurrenceRef.current = {
        signal: new AbortController().signal,
        targetTop: () => {
          const current = rowTop();
          return current === null ? null : current + offset + PROMPT_JUMP_TOP_INSET_PX;
        },
      };
      settleController.start(rowId);
      onNearBottomChange(false);
    },
    [
      active,
      cancelPendingStickToBottom,
      historyVirtualized,
      onNearBottomChange,
      rowVirtualizer,
      scrollContainerRef,
      settleController,
      setFollowOutput,
    ],
  );

  return {
    isJumpSettling: settleController.isActive,
    scrollToMessage,
    scrollToPlace, // YPaseo fork: see YPASEO.md
  };
}
