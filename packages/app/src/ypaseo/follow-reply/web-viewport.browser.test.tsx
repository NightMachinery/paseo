// The web viewport's half of "Follow a reply" in YPASEO.md.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StreamRenderInput, StreamViewportHandle } from "@/agent-stream/strategy";
import { createWebStreamStrategy } from "@/agent-stream/strategy-web";
import type { StreamItem } from "@/types/stream";
import type { RowPlace } from "../reading-place/store";
import { findReplyStart, lastRow, type SeenRow } from "./reply-start";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const VIEWPORT = 300;
const ROW = 40;
const rowStyle = { height: ROW };
const row = (kind: "user_message" | "assistant_message", id: string) =>
  ({ kind, id, text: id, timestamp: new Date(1_790_000_000_000) }) as StreamItem;
const renderRow = (item: StreamItem) => <div style={rowStyle}>{item.id}</div>;
const old = Array.from({ length: 60 }, (_, index) => row("assistant_message", `old-${index}`));
const question = row("user_message", "question");
const reply = (count: number, name = "reply") =>
  Array.from({ length: count }, (_, index) => row("assistant_message", `${name}-${index}`));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = `display:flex;flex-direction:column;width:500px;height:${VIEWPORT}px`;
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function frames(count = 20) {
  await act(async () => {
    for (let frame = 0; frame < count; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

function openChat({ virtualized = 0, above = 0, isMobileBreakpoint = true } = {}) {
  let seen: SeenRow | null = null;
  const reported: (RowPlace | null)[] = [];
  const strategy = createWebStreamStrategy({ isMobileBreakpoint });
  const viewportRef = React.createRef<StreamViewportHandle>();
  const show = async (rows: StreamItem[]) => {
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
      routeBottomAnchorRequest: { reason: "resume", agentId: "agent", requestKey: "agent:resume" },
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
      readingPlace: {
        startAt: null,
        isReplyStart: false,
        report: (next) => reported.push(next),
      },
      followReply: {
        stopAt: (groups) => {
          const rowId = findReplyStart(groups, seen);
          return rowId === null ? null : { rowId, offset: -above };
        },
        markSeen: (groups) => {
          seen = lastRow(groups);
        },
      },
    };
    act(() => root.render(strategy.render(input)));
    await frames();
  };
  const chat = () => host.querySelector<HTMLElement>('[data-testid="agent-chat-scroll"]')!;
  const scroll = (distance: number) =>
    act(() => {
      chat().dispatchEvent(new WheelEvent("wheel", { deltaY: distance }));
      chat().scrollTop += distance;
      chat().dispatchEvent(new Event("scroll"));
    });
  return {
    show,
    scroll,
    reported,
    viewportRef,
    topOf: (id: string) => {
      const element = chat().querySelector(`[data-history-row-id="${id}"]`);
      return element
        ? element.getBoundingClientRect().top - chat().getBoundingClientRect().top
        : null;
    },
    distanceFromEnd: () => chat().scrollHeight - chat().clientHeight - chat().scrollTop,
  };
}

describe.each([{ isMobileBreakpoint: true }, { isMobileBreakpoint: false }])(
  "a chat that stops at a reply's first line (compact: $isMobileBreakpoint)",
  (options) => {
    it("moves with a reply until its first line is at the top, then stands still", async () => {
      const chat = openChat(options);
      const asked = [...old, question];
      await chat.show(asked);
      await chat.show([...asked, ...reply(3)]);
      expect(chat.distanceFromEnd()).toBeLessThanOrEqual(1);
      expect(chat.reported.at(-1)).toBeNull();
      await chat.show([...asked, ...reply(7)]);
      expect(chat.distanceFromEnd()).toBeLessThanOrEqual(1);
      for (const count of [8, 9, 12, 30]) {
        await chat.show([...asked, ...reply(count)]);
        expect(chat.topOf("reply-0")).toBeCloseTo(0, 0);
      }
      expect(chat.distanceFromEnd()).toBeGreaterThan(500);
      expect(chat.reported.at(-1)).toEqual({ rowId: "reply-0", offset: 0 });
    });

    it("stops at the start of a reply that comes in one piece", async () => {
      const chat = openChat({ ...options, virtualized: 90 });
      const asked = [...old, question];
      await chat.show(asked);
      await chat.show([...asked, ...reply(80)]);
      expect(chat.topOf("reply-0")).toBeCloseTo(0, 0);
    });

    it("keeps the reader's own last line above it", async () => {
      const chat = openChat({ ...options, above: 30 });
      await chat.show([...old, question, ...reply(20)]);
      expect(chat.topOf("reply-0")).toBeCloseTo(30, 0);
    });

    it("goes to the end when asked, and stops at the next text from there", async () => {
      const chat = openChat(options);
      const asked = [...old, question, ...reply(20)];
      await chat.show(asked);
      expect(chat.topOf("reply-0")).toBeCloseTo(0, 0);
      act(() => chat.viewportRef.current!.scrollToBottom());
      await frames();
      expect(chat.distanceFromEnd()).toBeLessThanOrEqual(1);
      await chat.show([...asked, ...reply(20, "next")]);
      expect(chat.topOf("next-0")).toBeCloseTo(0, 0);
    });

    it("stops at the next text after the reader scrolled to the end, and stays where they scroll", async () => {
      const chat = openChat(options);
      const asked = [...old, question, ...reply(20)];
      await chat.show(asked);
      chat.scroll(chat.distanceFromEnd());
      await frames();
      expect(chat.reported.at(-1)).toBeNull();
      await chat.show([...asked, ...reply(3, "next")]);
      expect(chat.distanceFromEnd()).toBeLessThanOrEqual(1);
      await chat.show([...asked, ...reply(20, "next")]);
      expect(chat.topOf("next-0")).toBeCloseTo(0, 0);
      chat.scroll(-500);
      await frames();
      const place = chat.reported.at(-1)!;
      await chat.show([...asked, ...reply(40, "next")]);
      expect(chat.reported.at(-1)).toEqual(place);
    });

    it("opens at the start of a long reply, and at the end of a short one", async () => {
      const long = openChat(options);
      await long.show([...old, question, ...reply(30)]);
      expect(long.topOf("reply-0")).toBeCloseTo(0, 0);
      act(() => root.unmount());
      root = createRoot(host);
      const short = openChat(options);
      await short.show([...old, question, ...reply(4)]);
      expect(short.distanceFromEnd()).toBeLessThanOrEqual(1);
      await short.show([...old, question, ...reply(30)]);
      expect(short.topOf("reply-0")).toBeCloseTo(0, 0);
    });
  },
);
