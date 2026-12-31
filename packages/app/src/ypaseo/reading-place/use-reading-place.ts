// YPaseo fork: see YPASEO.md ("Reading place"). Reopens a chat where it was read, and keeps the
// place while the reader scrolls. When the row is there as the chat mounts, the viewport starts at
// it. Otherwise (the app was ended, or the row is further up than the history loaded so far) the
// chat opens at its end, and goes to the place once the row is loaded.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ReadingRowReplacements } from "@/agent-stream/reading-anchor";
import type { StreamViewportHandle } from "@/agent-stream/strategy";
import { isWeb } from "@/constants/platform";
import { useStableEvent } from "@/hooks/use-stable-event";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelinePromptJump } from "@/timeline/timeline-sync-plan";
import type { StreamItem, TimelinePosition } from "@/types/stream";
import type { FollowReplyPort } from "../follow-reply/use-follow-reply";
import { findPlace, isPlaceAbove } from "./find-row";
import {
  areReadingPlacesLoaded,
  getReadingPlace,
  loadReadingPlaces,
  readingPlaceKey,
  setReadingPlace,
  type ReadingPlace,
  type RowPlace,
} from "./store";

void loadReadingPlaces();

export interface ReadingPlacePort {
  /** Where the viewport starts instead of at the end. */
  startAt: RowPlace | null;
  /** It starts at a reply that was not seen: a short one leaves the chat at its end. */
  isReplyStart: boolean;
  /** The reader's place now; null while the chat follows its end. */
  report: (place: RowPlace | null) => void;
}

interface Visit {
  key: string | null;
  startAt: RowPlace | null;
  isReplyStart: boolean;
  /** Still to be brought on screen. */
  pending: ReadingPlace | null;
}

export interface UseReadingPlaceInput {
  serverId: string;
  agentId: string;
  enabled: boolean;
  tail: readonly StreamItem[];
  head: readonly StreamItem[];
  replacements: ReadingRowReplacements;
  followReply: FollowReplyPort | undefined;
}

export function useReadingPlace(input: UseReadingPlaceInput) {
  const { serverId, agentId, enabled, tail, head, replacements } = input;
  const key = enabled ? readingPlaceKey(serverId, agentId) : null;
  const [visit, setVisit] = useState<Visit>(() => {
    const place = key ? getReadingPlace(key) : null;
    if (!place) {
      const startAt = (key && input.followReply?.stopAt([tail, head])) || null;
      return { key, startAt, isReplyStart: startAt !== null, pending: null };
    }
    const startAt = findPlace(place, [...tail, ...head], replacements);
    return { key, startAt, isReplyStart: false, pending: startAt ? null : place };
  });
  // Another chat in the same view: its viewport is mounted already, so its place comes after.
  if (visit.key !== key) {
    setVisit({
      key,
      startAt: null,
      isReplyStart: false,
      pending: key ? getReadingPlace(key) : null,
    });
  }

  useEffect(() => {
    if (!key || areReadingPlacesLoaded()) return;
    let active = true;
    void loadReadingPlaces().then(() => {
      const place = getReadingPlace(key);
      if (active && place) {
        setVisit((now) => (now.key === key && !now.startAt ? { ...now, pending: place } : now));
      }
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [key]);

  return {
    startAt: visit.key === key ? visit.startAt : null,
    isReplyStart: visit.isReplyStart,
    pending: visit.key === key ? visit.pending : null,
    settle: useStableEvent(() => {
      setVisit((now) => (now.pending ? { ...now, pending: null } : now));
    }),
    key,
  };
}

export type ReadingPlaceVisit = ReturnType<typeof useReadingPlace>;

export interface UseReadingPlacePortInput extends UseReadingPlaceInput {
  visit: ReadingPlaceVisit;
  viewportRef: RefObject<StreamViewportHandle | null>;
  isReady: boolean;
  isActive: boolean;
  isMounted: (rowId: string) => boolean;
  revealRow: (rowId: string) => boolean;
  positionOf: (rowId: string) => TimelinePosition | undefined;
}

/** The viewport's side, and the late way to a place whose row was not there at mount. */
export function useReadingPlacePort(input: UseReadingPlacePortInput): ReadingPlacePort | undefined {
  const { visit, viewportRef, isReady, isActive, tail, head, replacements } = input;
  const { key, isReplyStart, pending, settle } = visit;
  // On web a chat that follows its end finds the reply's start in its first layout.
  const startAt = isWeb && isReplyStart ? null : visit.startAt;
  const fetchedRef = useRef<ReadingPlace | null>(null);
  const [fetchDone, setFetchDone] = useState<ReadingPlace | null>(null);

  useEffect(() => {
    if (!pending || !isReady || !isActive) return;
    const rows = [...tail, ...head];
    const found = findPlace(pending, rows, replacements);
    if (found) {
      if (!input.isMounted(found.rowId) && input.revealRow(found.rowId)) return;
      viewportRef.current?.scrollToPlace?.(found);
      settle();
      return;
    }
    if (!isPlaceAbove(pending, rows) || fetchDone === pending) {
      settle();
      return;
    }
    if (fetchedRef.current === pending) return;
    fetchedRef.current = pending;
    const place = pending;
    void (async () => {
      try {
        await getHostRuntimeStore().fetchAgentTimeline(
          input.serverId,
          input.agentId,
          planTimelinePromptJump({ epoch: place.epoch!, seq: place.seq! }),
        );
      } catch {
        // Without it the chat stays at its end, as it always did.
      }
      setFetchDone(place);
    })();
  });

  const report = useStableEvent((place: RowPlace | null) => {
    if (!key) return;
    if (!place) {
      // Opened at the end only until the place is loaded.
      if (!pending && areReadingPlacesLoaded()) setReadingPlace(key, null);
      return;
    }
    // The reader moved on before the place came.
    if (pending) settle();
    const position = input.positionOf(place.rowId);
    setReadingPlace(key, {
      ...place,
      epoch: position?.epoch ?? null,
      seq: position?.anchorSeq ?? null,
    });
  });
  return useMemo(
    () => (key ? { startAt, isReplyStart, report } : undefined),
    [key, startAt, isReplyStart, report],
  );
}
