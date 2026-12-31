// The web viewport's half of "Reading place" in YPASEO.md: it opens at the row it is told.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StreamRenderInput, StreamViewportHandle } from "@/agent-stream/strategy";
import { createWebStreamStrategy } from "@/agent-stream/strategy-web";
import type { StreamItem } from "@/types/stream";
import type { RowPlace } from "./store";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HEIGHTS = [40, 90, 25, 160];
const heightStyles = HEIGHTS.map((height) => ({ height }));
const rows: StreamItem[] = Array.from({ length: 120 }, (_, index) => ({
  kind: "user_message",
  id: `row-${index}`,
  text: `Row ${index}`,
  timestamp: new Date(1_790_000_000_000 + index * 1000),
}));
const renderRow = (item: StreamItem) => (
  <div style={heightStyles[Number(item.id.slice(4)) % HEIGHTS.length]}>{item.id}</div>
);

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "display:flex;flex-direction:column;width:500px;height:300px";
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
});

async function frames(count = 40) {
  await act(async () => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

/** A visit to the chat; `place` is what the last one left. */
function visit(place: RowPlace | null, { virtualized = 100, isMobileBreakpoint = true } = {}) {
  act(() => root?.unmount());
  root = createRoot(host);
  const reported: (RowPlace | null)[] = [];
  const strategy = createWebStreamStrategy({ isMobileBreakpoint });
  const viewportRef = React.createRef<StreamViewportHandle>();
  const input: StreamRenderInput = {
    agentId: "agent",
    segments: {
      historyVirtualized: rows.slice(0, virtualized),
      historyMounted: rows.slice(virtualized),
      liveHead: [],
    },
    boundary: { hasVirtualizedHistory: true, hasMountedHistory: true, hasLiveHead: false },
    renderers: {
      renderHistoryVirtualizedRow: renderRow,
      renderHistoryMountedRow: renderRow,
      renderLiveHeadRow: renderRow,
      renderLiveAuxiliary: () => null,
    },
    listEmptyComponent: null,
    viewportRef,
    routeBottomAnchorRequest: { reason: "resume", agentId: "agent", requestKey: "h:agent:resume" },
    isAuthoritativeHistoryReady: true,
    onNearBottomChange: () => {},
    onNearHistoryStart: async () => true,
    isLoadingOlderHistory: false,
    hasOlderHistory: false,
    olderHistoryProgressKey: null,
    scrollEnabled: true,
    listStyle: null,
    baseListContentContainerStyle: null,
    forwardListContentContainerStyle: null,
    contentMaxWidth: 800,
    readingPlace: { startAt: place, isReplyStart: false, report: (next) => reported.push(next) },
  };
  act(() => root!.render(strategy.render(input)));
  const chat = host.querySelector<HTMLElement>('[data-testid="agent-chat-scroll"]')!;
  return {
    reported,
    chat,
    viewportRef,
    offsetOf: (id: string) => {
      const row = chat.querySelector(`[data-history-row-id="${id}"]`);
      return row ? chat.getBoundingClientRect().top - row.getBoundingClientRect().top : null;
    },
    distanceFromEnd: () => chat.scrollHeight - chat.clientHeight - chat.scrollTop,
    scrollUp: (distance: number) =>
      act(() => {
        chat.dispatchEvent(new WheelEvent("wheel", { deltaY: -distance }));
        chat.scrollTop -= distance;
        chat.dispatchEvent(new Event("scroll"));
      }),
  };
}

describe.each([{ isMobileBreakpoint: true }, { isMobileBreakpoint: false }])(
  "a chat that is opened again (compact: $isMobileBreakpoint)",
  (options) => {
    it("stands where it was left, to the pixel", async () => {
      const first = visit(null, options);
      await frames();
      expect(first.distanceFromEnd()).toBeLessThanOrEqual(1);
      expect(first.reported.at(-1)).toBeNull();
      first.scrollUp(3333);
      await frames();
      const left = first.reported.at(-1)!;
      expect(first.offsetOf(left.rowId)).toBeCloseTo(left.offset, 0);

      const second = visit(left, options);
      await frames();
      expect(second.offsetOf(left.rowId)).toBeCloseTo(left.offset, 0);
      expect(second.distanceFromEnd()).toBeGreaterThan(500);
      const kept = second.reported.at(-1)!;
      expect(kept.rowId).toBe(left.rowId);
      expect(kept.offset).toBeCloseTo(left.offset, 0);
    });

    it("opens at a row that is not mounted yet, and at one near the end", async () => {
      const far = visit({ rowId: "row-7", offset: 100 }, options);
      await frames();
      expect(far.offsetOf("row-7")).toBeCloseTo(100, 0);
      const near = visit({ rowId: "row-115", offset: 30 }, options);
      await frames();
      expect(near.offsetOf("row-115")).toBeCloseTo(30, 0);
    });

    it("follows the end again after a jump there", async () => {
      const chat = visit({ rowId: "row-50", offset: 0 }, options);
      await frames();
      act(() => chat.viewportRef.current!.scrollToBottom());
      await frames();
      expect(chat.distanceFromEnd()).toBeLessThanOrEqual(1);
      expect(chat.reported.at(-1)).toBeNull();
    });

    it("goes to a place that comes late", async () => {
      const chat = visit(null, options);
      await frames();
      act(() => chat.viewportRef.current!.scrollToPlace!({ rowId: "row-33", offset: 60 }));
      await frames();
      expect(chat.offsetOf("row-33")).toBeCloseTo(60, 0);
    });
  },
);
