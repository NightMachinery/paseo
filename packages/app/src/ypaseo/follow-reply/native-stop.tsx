// YPaseo fork: see YPASEO.md ("Follow a reply"). The phone viewport's half. While a chat follows
// its end, the native end pin moves it in the frame a line mounts, so the stop has to be native
// too: a mark in the reply's first row, at the offset to stop at. PaseoScrollView.java finds it by
// its native ID and does not let the pin move the chat past it. `useNativeReplyStop` then lets go of
// the end; it also moves the chat back where no mark could stop it (iOS, a row not mounted yet).
import { createContext, useContext, useMemo, useState } from "react";
import { View, type ViewStyle } from "react-native";
import type { BottomAnchorRouteRequest } from "@/agent-stream/bottom-anchor-controller";
import { useStableEvent } from "@/hooks/use-stable-event";
import type { StreamItem } from "@/types/stream";
import type { NativePromptJump } from "../prompt-pill/use-native-prompt-jump";
import type { RowPlace } from "../reading-place/store";
import type { ReadingPlacePort } from "../reading-place/use-reading-place";
import type { FollowReplyPort } from "./use-follow-reply";

const REPLY_STOP_NATIVE_ID = "ypaseo-reply-stop";
const LANDED_PX = 2;

export const ReplyStopContext = createContext<RowPlace | null>(null);

export function ReplyStopMark({ rowId }: { rowId: string }) {
  const stop = useContext(ReplyStopContext);
  const top = stop?.rowId === rowId ? stop.offset : null;
  const style = useMemo<ViewStyle>(
    () => ({ position: "absolute", top: top ?? 0, left: 0, width: 0, height: 0 }),
    [top],
  );
  if (top === null) return null;
  return (
    <View collapsable={false} nativeID={REPLY_STOP_NATIVE_ID} pointerEvents="none" style={style} />
  );
}

export interface NativeReplyStopInput {
  followReply: FollowReplyPort | undefined;
  rows: readonly StreamItem[];
  /** The pane header covers this much of the viewport's top. */
  topOverlayInset: number;
  isFollowing: () => boolean;
  distanceFromEnd: () => number;
  detach: () => void;
  jump: Pick<NativePromptJump, "placeError" | "scrollToPlace" | "guardPlace">;
}

/**
 * Lets go of the end once following it would move the reply's first line past its place. `settled`
 * says that nothing moves any more: only then a line that is not at its place is brought there.
 */
export function useNativeReplyStop(input: NativeReplyStopInput) {
  const { followReply, rows, topOverlayInset } = input;
  const readStop = (): RowPlace | null => {
    const place = followReply?.stopAt([rows]);
    return place ? { ...place, offset: place.offset - topOverlayInset } : null;
  };
  const { rowId, offset } = readStop() ?? {};
  const replyStop = useMemo(
    () => (rowId === undefined || offset === undefined ? null : { rowId, offset }),
    [offset, rowId],
  );
  const stopAtReply = useStableEvent((settled: boolean): boolean => {
    if (!input.isFollowing()) return false;
    const place = readStop();
    // How far the row is below its place. The end is `distanceFromEnd` further down.
    const error = place && input.jump.placeError(place);
    if (!place || typeof error !== "number") return false;
    if (error >= 0 && input.distanceFromEnd() <= error + 1) return false;
    if (Math.abs(error) <= LANDED_PX) {
      input.detach();
      input.jump.guardPlace(place);
      return true;
    }
    if (settled) input.jump.scrollToPlace(place);
    return settled;
  });
  return { replyStop, stopAtReply };
}

/**
 * Where the list opens. A place the reader left counts from the list's top, which the pane header
 * covers; a reply's first line belongs below the header.
 */
export function nativeStartPlace(
  port: Pick<ReadingPlacePort, "startAt" | "isReplyStart"> | undefined,
  topOverlayInset: number,
): RowPlace | null {
  const place = port?.startAt ?? null;
  return place && port?.isReplyStart ? { ...place, offset: place.offset - topOverlayInset } : place;
}

/**
 * LegendList places its rows once: at the row the reader left, at the reply not seen yet, or at the
 * end. Entering the chat asks for the end, which a start elsewhere leaves out.
 */
export function useNativeStart(input: {
  readingPlace: ReadingPlacePort | undefined;
  topOverlayInset: number;
  rows: readonly StreamItem[];
  agentId: string;
  routeRequest: BottomAnchorRouteRequest | null;
}) {
  const { readingPlace, topOverlayInset, rows, agentId, routeRequest } = input;
  const [startAt] = useState(() => {
    const place = nativeStartPlace(readingPlace, topOverlayInset);
    return place && rows.some((row) => row.id === place.rowId) ? { ...place, agentId } : null;
  });
  const startIndex = startAt ? rows.findIndex((row) => row.id === startAt.rowId) : -1;
  const initialScroll = useMemo(
    () =>
      startAt && startIndex >= 0
        ? { index: startIndex, viewOffset: -startAt.offset, viewPosition: 0 }
        : undefined,
    [startAt, startIndex],
  );
  const skipsEnd = startAt !== null && routeRequest?.agentId === startAt.agentId;
  return {
    startAt,
    startMode: startAt ? ("detached" as const) : ("sticky-bottom" as const),
    initialScroll,
    routeRequest: skipsEnd ? null : routeRequest,
  };
}

/** Whether the list opened at a reply that was not seen, and not where the reader left it. */
export const opensAtReply = (startAt: RowPlace | null, port: ReadingPlacePort | undefined) =>
  startAt !== null && port?.isReplyStart === true;
