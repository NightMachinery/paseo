// YPaseo fork: see YPASEO.md ("Follow a reply"). A chat may move with a reply only until the
// reply's first line is at the top. This is what the viewports ask: where that line is, and how
// much stays above it. They stop there by letting go of the end, as if the reader had scrolled.
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { getFollowReply } from "@getpaseo/protocol/agent-labels";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem } from "@/types/stream";
import { createPlaceStore } from "../reading-place/place-store";
import { getReadingPlace, readingPlaceKey, type RowPlace } from "../reading-place/store";
import { findReplyStart, lastRow, type SeenRow } from "./reply-start";

type RowGroups = readonly (readonly StreamItem[])[];

/** The last line of the reader's own message, with the space around it. */
const OWN_LINE_PX = 56;

const seenRows = createPlaceStore("ypaseo.seen-replies");
void seenRows.load();

export interface FollowReplyPort {
  /** The place the view must not move past; null while everything has been seen. */
  stopAt: (rowGroups: RowGroups) => RowPlace | null;
  /** The reader is at the end: from here, the next text stops at its own first line. */
  markSeen: (rowGroups: RowGroups) => void;
}

export interface UseFollowReplyInput {
  serverId: string;
  agentId: string;
  enabled: boolean;
  isActive: boolean;
  tail: readonly StreamItem[];
  head: readonly StreamItem[];
}

export function useFollowReply(input: UseFollowReplyInput): FollowReplyPort | undefined {
  const { serverId, agentId, enabled, isActive } = input;
  const choice = useSessionStore((s) =>
    getFollowReply(s.sessions[serverId]?.agents.get(agentId)?.labels),
  );
  const key = readingPlaceKey(serverId, agentId);
  const isOn = enabled && (choice === "start" || choice === "start-below-mine");
  // Read in the event that sets it, before the next render.
  const seenRef = useRef<{ key: string; row: SeenRow } | null>(null);
  const [seen, setSeen] = useState<SeenRow | null>(null);

  const markSeen = useStableEvent((rowGroups: RowGroups) => {
    const row = lastRow(rowGroups);
    if (!isOn || !row) return;
    seenRef.current = { key, row };
    seenRows.set(key, { ...row, offset: 0 });
    setSeen(row);
  });
  // A chat that is left at its end has been seen; one that was scrolled away has a place instead.
  const leave = useStableEvent(() => {
    if (!getReadingPlace(key)) markSeen([input.tail, input.head]);
  });
  // Switched on in a chat that is open: what it shows has been seen, and the view stays.
  const wasRef = useRef({ key, isOn });
  useEffect(() => {
    const was = wasRef.current;
    wasRef.current = { key, isOn };
    if (isOn && !was.isOn && was.key === key) leave();
  }, [isOn, key, leave]);
  const isVisible = isOn && isActive;
  useEffect(() => {
    if (!isVisible) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") leave();
    });
    return () => {
      subscription.remove();
      leave();
    };
  }, [isVisible, key, leave]);

  const inset = choice === "start-below-mine" ? OWN_LINE_PX : 0;
  return useMemo(() => {
    // A new port for each row seen, so that whoever remembers its answer asks again.
    void seen;
    if (!isOn) return undefined;
    return {
      stopAt: (rowGroups) => {
        const known = seenRef.current?.key === key ? seenRef.current.row : seenRows.get(key);
        const rowId = findReplyStart(rowGroups, known);
        return rowId === null ? null : { rowId, offset: -inset };
      },
      markSeen,
    };
  }, [inset, isOn, key, markSeen, seen]);
}
