// YPaseo fork: see YPASEO.md ("Workspace switcher"). On phones, a small floating button at the
// bottom left of the chat, on the row of jump-to-latest and the prompt pill: "⇄ <last workspace>"
// with its status dot. A tap goes to the last workspace (separate taps toggle between the last
// two). Holding it HOLD_MS raises a ladder of the most recent workspaces, the nearest row being
// the one you are in; drag up and release on a row to go there (gesture.ts has the rules).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  Text,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useStoreWithEqualityFn } from "zustand/traditional";
import * as Haptics from "expo-haptics";
import ArrowLeftRight from "lucide-react-native/icons/arrow-left-right";
import { PressHighlight } from "@/components/ui/press-highlight";
import { isNative } from "@/constants/platform";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useHosts } from "@/runtime/host-runtime";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { formatCompactTimeAgo } from "@/utils/time";
import { DisconnectedMark } from "@/ypaseo/disconnected-hosts/mark";
import { deriveShownWorkspaceStatus } from "@/workspace-status";
import type { RecentPlace } from "../evil/commands/recent";
import {
  HOLD_MS,
  IDLE,
  reduceLadder,
  type LadderEvent,
  type LadderGeometry,
  type LadderPhase,
} from "./gesture";
import { ladderRows, lastWorkspace, placeKey } from "./model";
import {
  beginLadder,
  currentPlace,
  endLadder,
  findWorkspace,
  isWorkspaceAlive,
  switchToLastWorkspace,
  useSwitcherState,
  workspaceDisplayName,
} from "./store";

const ThemedArrows = withUnistyles(ArrowLeftRight);
const arrowsColor = (theme: Theme) => ({ color: theme.colors.foreground });
const arrowsActiveColor = (theme: Theme) => ({ color: theme.colors.primaryForeground });

/** The floating row (jump-to-latest) is 48 tall; the button is centred in it. */
const ROW_HEIGHT = 48;
const BUTTON_HEIGHT = 40;
const EDGE = 16;
/** Space kept between the button and jump-to-latest, which is 48 wide at the centre. */
const CENTER_CLEARANCE = 24 + 8;
const LADDER_GAP = 8;
const LADDER_ROW_HEIGHT = 52;
const LADDER_HEADER_HEIGHT = 32;
const LADDER_MAX_WIDTH = 320;
const LADDER_TOP_MARGIN = 8;
/** The ladder's vertical padding plus its border: row 0 starts this far above its bottom edge. */
const LADDER_PADDING = 4;
const LADDER_INSET = LADDER_PADDING + 1;

/** The transcript's bottom inset with the switcher shown: up to the top of the floating button
 * row plus a gap, so the end of the chat scrolls clear of the buttons. */
export function workspaceSwitcherTailClearance(
  tailClearance: number,
  controlOffset: number,
  shown: boolean,
): number {
  return shown ? Math.max(tailClearance, controlOffset + ROW_HEIGHT + LADDER_GAP) : tailClearance;
}

/** Whether the switcher shows here: the phone app (Android or iOS, compact layout). */
export function useWorkspaceSwitcherShown(): boolean {
  const compact = useIsCompactFormFactor();
  return isNative && compact;
}

function haptic(kind: "open" | "tick"): void {
  if (!isNative) return;
  const done =
    kind === "open"
      ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      : Haptics.selectionAsync();
  void done.catch(() => {});
}

type Bucket = ReturnType<typeof deriveShownWorkspaceStatus>["status"];

interface Summary {
  key: string;
  name: string;
  bucket: Bucket | null;
}

const STATUS_TEXT: Record<Bucket, string> = {
  needs_input: "needs you",
  failed: "failed",
  running: "working",
  waiting: "Waiting",
  attention: "finished",
  done: "idle",
  disconnected: "disconnected",
};

function summariesEqual(a: readonly Summary[], b: readonly Summary[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, i) =>
        item.key === b[i]?.key && item.name === b[i]?.name && item.bucket === b[i]?.bucket,
    )
  );
}

/** Name and status of each place, from the session store; stored names for hosts not loaded. */
function useSummaries(
  places: readonly RecentPlace[],
  storedNames: Readonly<Record<string, string>>,
): readonly Summary[] {
  const pendingCreateAttempts = useCreateFlowStore((store) => store.pendingByDraftId);
  return useStoreWithEqualityFn(
    useSessionStore,
    (store) =>
      places.map((place) => {
        const key = placeKey(place);
        const session = store.sessions[place.serverId];
        const workspace = findWorkspace(place, store.sessions);
        if (!session || !workspace) {
          return { key, name: storedNames[key] ?? place.workspaceId, bucket: null };
        }
        const { status } = deriveShownWorkspaceStatus({
          hostDisconnected: session.hostDisconnected,
          serverId: place.serverId,
          workspace,
          pendingCreateAttempts,
          workspaceAgentActivity: session.workspaceAgentActivity,
        });
        return { key, name: workspaceDisplayName(workspace), bucket: status };
      }),
    summariesEqual,
  );
}

/** The ladder's phase, kept in a ref for the touch handlers and in state for rendering; runs
 * each step's effect on the list. */
function useLadder(): { phase: LadderPhase; dispatch: (event: LadderEvent) => void } {
  const [phase, setPhase] = useState<LadderPhase>(IDLE);
  const phaseRef = useRef<LadderPhase>(IDLE);
  const dispatch = useCallback((event: LadderEvent) => {
    const step = reduceLadder(phaseRef.current, event);
    phaseRef.current = step.phase;
    setPhase(step.phase);
    const effect = step.effect;
    if (!effect) return;
    if (effect.kind === "open") {
      beginLadder();
      haptic("open");
    } else if (effect.kind === "tick") {
      haptic("tick");
    } else {
      endLadder(effect.row);
    }
  }, []);
  // Close the ladder if this view goes away with it open, so the order does not stay frozen.
  useEffect(
    () => () => {
      if (phaseRef.current.kind !== "idle") endLadder(null);
    },
    [],
  );
  useEffect(() => {
    if (phase.kind !== "open") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      dispatch({ type: "dismiss" });
      return true;
    });
    return () => sub.remove();
  }, [phase.kind, dispatch]);
  return { phase, dispatch };
}

/**
 * The button's touch, driven by hand: released before HOLD_MS it is a tap (to the last
 * workspace); held, it opens the ladder and the finger's travel walks the rows.
 */
function useButtonGesture(input: {
  phase: LadderPhase;
  dispatch: (event: LadderEvent) => void;
  geometryRef: { current: LadderGeometry };
}) {
  const { dispatch, geometryRef } = input;
  const openRef = useRef(false);
  openRef.current = input.phase.kind === "open";
  const touchRef = useRef<{ startY: number; timer: ReturnType<typeof setTimeout> | null } | null>(
    null,
  );
  return useMemo(
    () =>
      Gesture.Manual()
        .runOnJS(true)
        .onTouchesDown((event, manager) => {
          const touch = event.allTouches[0];
          if (!touch || touchRef.current) return;
          manager.activate();
          if (openRef.current) {
            // A press on the button while the ladder is open closes it.
            touchRef.current = { startY: touch.absoluteY, timer: null };
            dispatch({ type: "dismiss" });
            return;
          }
          const timer = setTimeout(() => {
            if (touchRef.current) touchRef.current.timer = null;
            dispatch({ type: "hold" });
          }, HOLD_MS);
          touchRef.current = { startY: touch.absoluteY, timer };
        })
        .onTouchesMove((event) => {
          const touch = event.allTouches[0];
          const start = touchRef.current;
          if (!touch || !start || start.timer) return;
          dispatch({
            type: "move",
            dy: touch.absoluteY - start.startY,
            geometry: geometryRef.current,
          });
        })
        .onTouchesUp((_event, manager) => {
          const start = touchRef.current;
          touchRef.current = null;
          if (start?.timer) {
            clearTimeout(start.timer);
            switchToLastWorkspace();
          } else {
            dispatch({ type: "release" });
          }
          manager.end();
        })
        .onTouchesCancelled((_event, manager) => {
          const start = touchRef.current;
          touchRef.current = null;
          if (start?.timer) clearTimeout(start.timer);
          dispatch({ type: "cancel" });
          manager.end();
        }),
    [dispatch, geometryRef],
  );
}

export const WorkspaceSwitcher = memo(function WorkspaceSwitcher({
  bottomOffset,
}: {
  /** The bottom of the jump-to-latest row, as the stream view places it. */
  bottomOffset: number;
}) {
  const shown = useWorkspaceSwitcherShown();
  if (!shown) return null;
  return <WorkspaceSwitcherControl bottomOffset={bottomOffset} />;
});

function WorkspaceSwitcherControl({ bottomOffset }: { bottomOffset: number }) {
  const state = useSwitcherState();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { phase, dispatch } = useLadder();

  const last = lastWorkspace(state, currentPlace(state), isWorkspaceAlive);
  const rows = ladderRows(state);
  const ladderUp = phase.kind !== "idle" && rows.length > 0;

  // Rows that fit between the button and the top of the chat.
  const ladderBottom = bottomOffset + ROW_HEIGHT / 2 + BUTTON_HEIGHT / 2 + LADDER_GAP;
  const room = size.height - ladderBottom - LADDER_HEADER_HEIGHT - LADDER_TOP_MARGIN;
  const fit = Math.max(1, Math.floor(room / LADDER_ROW_HEIGHT));
  const shownRows = useMemo(() => rows.slice(0, fit), [rows, fit]);
  const geometryRef = useRef<LadderGeometry>({ firstRowOffset: 0, rowHeight: 0, rowCount: 0 });
  geometryRef.current = {
    firstRowOffset: BUTTON_HEIGHT / 2 + LADDER_GAP + LADDER_INSET,
    rowHeight: LADDER_ROW_HEIGHT,
    rowCount: shownRows.length,
  };
  const gesture = useButtonGesture({ phase, dispatch, geometryRef });

  const summaryPlaces = useMemo(() => {
    if (ladderUp) return shownRows;
    return last ? [last] : [];
  }, [ladderUp, shownRows, last]);
  const summaries = useSummaries(summaryPlaces, state.names);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
  }, []);

  // Nothing to switch to yet (a fresh install): no button.
  if (!last && !ladderUp) {
    return <View style={styles.fill} pointerEvents="none" onLayout={onLayout} />;
  }

  const targetRow = phase.kind === "dragging" ? phase.row : null;
  return (
    <View style={styles.fill} pointerEvents="box-none" onLayout={onLayout}>
      {ladderUp ? (
        <Ladder
          rows={shownRows}
          summaries={summaries}
          seenAt={state.seenAt}
          open={phase.kind === "open"}
          targetRow={targetRow}
          bottom={ladderBottom}
          width={Math.min(LADDER_MAX_WIDTH, Math.max(0, size.width - 2 * EDGE))}
          dispatch={dispatch}
        />
      ) : null}
      <View
        style={[
          styles.buttonColumn,
          {
            bottom: bottomOffset + (ROW_HEIGHT - BUTTON_HEIGHT) / 2,
            maxWidth: Math.max(96, size.width / 2 - CENTER_CLEARANCE - EDGE),
          },
        ]}
        pointerEvents="box-none"
      >
        <GestureDetector gesture={gesture}>
          <SwitcherButton
            summary={ladderUp ? undefined : summaries[0]}
            target={targetRow !== null && targetRow > 0 ? summaries[targetRow] : undefined}
            ladderUp={ladderUp}
            dispatch={dispatch}
          />
        </GestureDetector>
      </View>
    </View>
  );
}

const ACCESSIBILITY_ACTIONS = [
  { name: "activate" as const },
  { name: "longpress" as const, label: "Recent workspaces" },
];

function SwitcherButton(props: {
  /** The last workspace, shown while the ladder is down. */
  summary: Summary | undefined;
  /** The row under the finger while dragging, other than the workspace you are in. */
  target: Summary | undefined;
  ladderUp: boolean;
  dispatch: (event: LadderEvent) => void;
}) {
  const { summary, target, ladderUp, dispatch } = props;
  const onAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === "activate") switchToLastWorkspace();
      if (event.nativeEvent.actionName === "longpress") {
        dispatch({ type: "hold" });
        dispatch({ type: "release" });
      }
    },
    [dispatch],
  );
  let name = summary?.name ?? "";
  if (target) name = target.name;
  else if (ladderUp) name = "Stay here";
  const bucket = target || ladderUp ? null : (summary?.bucket ?? null);
  return (
    <View
      style={[styles.button, target ? styles.buttonActive : null]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={summary ? `Switch to ${summary.name}` : "Switch workspace"}
      accessibilityHint="Hold and drag up for recent workspaces"
      accessibilityActions={ACCESSIBILITY_ACTIONS}
      onAccessibilityAction={onAccessibilityAction}
      testID="ws-switcher-button"
    >
      {target ? (
        <ThemedArrows size={16} uniProps={arrowsActiveColor} />
      ) : (
        <ThemedArrows size={16} uniProps={arrowsColor} />
      )}
      <Text
        style={[styles.buttonText, target ? styles.buttonTextActive : null]}
        numberOfLines={1}
        testID="ws-switcher-label"
      >
        {name}
      </Text>
      {bucket ? <StatusDot bucket={bucket} /> : null}
    </View>
  );
}

function Ladder(props: {
  rows: readonly RecentPlace[];
  summaries: readonly Summary[];
  seenAt: Readonly<Record<string, number>>;
  open: boolean;
  targetRow: number | null;
  bottom: number;
  width: number;
  dispatch: (event: LadderEvent) => void;
}) {
  const { dispatch } = props;
  const hosts = useHosts();
  const hostLabels = useMemo(
    () => new Map(hosts.map((host) => [host.serverId, host.label])),
    [hosts],
  );
  const dismiss = useCallback(() => dispatch({ type: "dismiss" }), [dispatch]);
  const tapRow = useCallback((row: number) => dispatch({ type: "tapRow", row }), [dispatch]);
  const pointerEvents = props.open ? "auto" : "none";
  const now = Date.now();
  return (
    <>
      <PressHighlight
        style={styles.backdrop}
        onPress={dismiss}
        pointerEvents={pointerEvents}
        accessibilityLabel="Close recent workspaces"
        testID="ws-switcher-backdrop"
      />
      <View
        style={[styles.ladder, { bottom: props.bottom, width: props.width }]}
        pointerEvents={pointerEvents}
        testID="ws-switcher-ladder"
      >
        {props.rows.map((place, row) => {
          const summary = props.summaries[row];
          const key = placeKey(place);
          const seenAt = props.seenAt[key];
          let ago = "";
          if (row === 0) ago = "now";
          else if (seenAt !== undefined)
            ago = formatCompactTimeAgo(new Date(seenAt), new Date(now));
          return (
            <LadderRow
              key={key}
              row={row}
              name={summary?.name ?? place.workspaceId}
              bucket={summary?.bucket ?? null}
              host={hostLabels.get(place.serverId) ?? place.serverId}
              ago={ago}
              selected={row === props.targetRow}
              onPress={tapRow}
            />
          );
        })}
        <Text style={styles.ladderHeader} numberOfLines={1}>
          {props.open ? "RECENT WORKSPACES · TAP TO GO" : "RECENT WORKSPACES · RELEASE TO GO"}
        </Text>
      </View>
    </>
  );
}

const DOT_STYLE = {
  needs_input: "dotNeedsInput",
  failed: "dotFailed",
  running: "dotRunning",
  waiting: "dotRunning",
  attention: "dotAttention",
  done: "dotDone",
} as const satisfies Record<Exclude<Bucket, "disconnected">, string>;

function StatusDot({ bucket }: { bucket: Bucket | null }) {
  if (bucket === "disconnected") return <DisconnectedMark />;
  return <View style={[styles.dot, styles[DOT_STYLE[bucket ?? "done"]]]} />;
}

const LadderRow = memo(function LadderRow(props: {
  row: number;
  name: string;
  bucket: Bucket | null;
  host: string;
  ago: string;
  selected: boolean;
  onPress: (row: number) => void;
}) {
  const { row, onPress } = props;
  const press = useCallback(() => onPress(row), [onPress, row]);
  const here = row === 0;
  const status = props.bucket ? STATUS_TEXT[props.bucket] : null;
  const detail = status ? `${props.host} · ${status}` : props.host;
  const textSelected = props.selected ? styles.rowTextSelected : null;
  return (
    <PressHighlight
      style={[styles.row, props.selected ? styles.rowSelected : null]}
      highlightStyle={styles.rowPressed}
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={here ? `${props.name}, you are here` : props.name}
      testID={`ws-switcher-row-${row}`}
    >
      <StatusDot bucket={props.bucket} />
      <View style={[styles.rowBody, here && !props.selected ? styles.rowHere : null]}>
        <Text style={[styles.rowName, textSelected]} numberOfLines={1}>
          {here ? `${props.name} (here)` : props.name}
        </Text>
        <Text style={[styles.rowDetail, textSelected]} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      <Text style={[styles.rowAgo, textSelected]}>{props.ago}</Text>
    </PressHighlight>
  );
});

function dotColor(theme: Theme, bucket: Bucket): string {
  return getStatusDotColor({ theme, bucket, showDoneAsInactive: true }) ?? theme.colors.border;
}

const styles = StyleSheet.create((theme) => ({
  fill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.18)",
  },
  buttonColumn: {
    position: "absolute",
    left: EDGE,
    height: BUTTON_HEIGHT,
  },
  button: {
    height: BUTTON_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    borderRadius: BUTTON_HEIGHT / 2,
    backgroundColor: theme.colors.surface2,
    ...theme.shadow.sm,
  },
  buttonActive: {
    backgroundColor: theme.colors.primary,
  },
  buttonText: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  buttonTextActive: {
    color: theme.colors.primaryForeground,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotNeedsInput: { backgroundColor: dotColor(theme, "needs_input") },
  dotFailed: { backgroundColor: dotColor(theme, "failed") },
  dotRunning: { backgroundColor: dotColor(theme, "running") },
  dotAttention: { backgroundColor: dotColor(theme, "attention") },
  dotDone: { backgroundColor: dotColor(theme, "done") },
  ladder: {
    position: "absolute",
    left: EDGE,
    flexDirection: "column-reverse",
    paddingVertical: LADDER_PADDING,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: "hidden",
    ...theme.shadow.md,
  },
  ladderHeader: {
    height: LADDER_HEADER_HEIGHT,
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[2],
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    letterSpacing: 0.5,
  },
  row: {
    height: LADDER_ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[3],
  },
  rowSelected: {
    backgroundColor: theme.colors.primary,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface3,
  },
  rowHere: {
    opacity: 0.5,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowName: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  rowDetail: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  rowAgo: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  rowTextSelected: {
    color: theme.colors.primaryForeground,
  },
}));
