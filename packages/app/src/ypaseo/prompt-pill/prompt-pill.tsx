// YPaseo fork: see YPASEO.md ("Prompt pill"). `▲ 3/12 ▼` above the composer, beside
// jump-to-latest: the arrows step through your prompts, a tap on the counter lists them, and a
// vertical drag on the counter scrubs through them with a preview bubble.
import { memo, useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import * as Haptics from "expo-haptics";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import { isNative } from "@/constants/platform";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import type { ChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";
import { useIsNearBottom, type NearBottom } from "@/agent-stream/near-bottom";
import type { Theme } from "@/styles/theme";
import {
  promptNavigationFrom,
  promptNavigationTarget,
  type PromptJump,
  type PromptNavigationDirection,
} from "../prompt-navigation";
import {
  promptIndexOfSeq,
  PROMPT_PILL_MIN_PROMPTS,
  promptPillCounterLabel,
  scrubStartIndex,
  scrubStepPx,
  scrubTargetIndex,
  shouldShowPromptPill,
  singleLinePreview,
} from "./model";
import { PromptListSheet } from "./prompt-list-sheet";

const ThemedChevronUp = withUnistyles(ChevronUp);
const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const iconColor = (theme: Theme) => ({ color: theme.colors.foreground });
const disabledIconColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const spinnerColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const PILL_HEIGHT = 40;
// The jump-to-latest button is 48 wide and centred; the pill sits this far right of the centre.
const PILL_OFFSET_FROM_CENTER = 24 + 8;
const ARROW_ICON_SIZE = 20;
const ENABLED_STATE = Object.freeze({ disabled: false });
const DISABLED_STATE = Object.freeze({ disabled: true });

function tickHaptic() {
  if (!isNative) return;
  void Haptics.selectionAsync().catch(() => {});
}

export interface PromptPillProps {
  outline: ChatOutline;
  /** Chat Outline on and the host serves the prompt index (`useChatOutlineRail().enabled`). */
  outlineEnabled: boolean;
  /** The desktop rail is shown for this pane (`useChatOutlineRail().inset > 0`). */
  railShown: boolean;
  nearBottom: NearBottom;
  isTimelineDetached: boolean;
  bottomOffset: number;
}

/** Renders nothing unless the pill should show; see `shouldShowPromptPill`. */
export const PromptPill = memo(function PromptPill(props: PromptPillProps) {
  const isNearBottom = useIsNearBottom(props.nearBottom);
  const visible = shouldShowPromptPill({
    outlineEnabled: props.outlineEnabled,
    railShown: props.railShown,
    promptCount: props.outline.prompts.length,
    isNearBottom,
    isTimelineDetached: props.isTimelineDetached,
  });
  // The sheet stays mounted whenever the pill could show, so a jump from it that lands at the
  // end (hiding the pill) still lets it animate closed.
  const canList =
    props.outlineEnabled &&
    !props.railShown &&
    props.outline.prompts.length >= PROMPT_PILL_MIN_PROMPTS;
  const [sheet, setSheet] = useState({ open: false, openedAtSeq: null as number | null, key: 0 });
  const { activePrompt } = props.outline;
  const openSheet = useCallback(
    () =>
      setSheet((current) => ({
        open: true,
        openedAtSeq: activePrompt.getActiveSeq(),
        key: current.key + 1,
      })),
    [activePrompt],
  );
  const closeSheet = useCallback(
    () => setSheet((current) => (current.open ? { ...current, open: false } : current)),
    [],
  );
  return (
    <>
      {visible ? (
        <PromptPillControl
          outline={props.outline}
          bottomOffset={props.bottomOffset}
          onOpenList={openSheet}
        />
      ) : null}
      {sheet.open || canList ? (
        <PromptListSheet
          visible={sheet.open}
          outline={props.outline}
          openedAtSeq={sheet.openedAtSeq}
          openKey={sheet.key}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );
});

function PromptPillControl({
  outline,
  bottomOffset,
  onOpenList,
}: {
  outline: ChatOutline;
  bottomOffset: number;
  onOpenList: () => void;
}) {
  const { prompts, activePrompt, jumpToPrompt, pendingJumpSeq } = outline;
  const activeSeq = useSyncExternalStore(activePrompt.subscribe, activePrompt.getActiveSeq);
  // A jump that is still loading (or revealing) history stands for the position: the counter
  // shows where it is going, and the arrows step on from there.
  const shownSeq = pendingJumpSeq ?? activeSeq;
  const activeIndex = promptIndexOfSeq(prompts, shownSeq);
  const promptSeqs = useMemo(() => prompts.map((prompt) => prompt.seq), [prompts]);
  const lastJump = useRef<PromptJump | null>(null);
  const pendingJumpSeqRef = useRef(pendingJumpSeq);
  pendingJumpSeqRef.current = pendingJumpSeq;

  const previousSeq = promptNavigationTarget(promptSeqs, shownSeq, "previous");
  const nextSeq = promptNavigationTarget(promptSeqs, shownSeq, "next");

  // A tap sent before the transcript reports the last jump's position goes on from that jump,
  // as the Alt+Up / Alt+Down keys do (prompt-navigation.ts).
  const step = useCallback(
    (direction: PromptNavigationDirection) => {
      const now = performance.now();
      const from =
        pendingJumpSeqRef.current ??
        promptNavigationFrom(activePrompt.getActiveSeq(), lastJump.current, now);
      const target = promptNavigationTarget(promptSeqs, from, direction);
      if (target === null) return;
      lastJump.current = { from: activePrompt.getActiveSeq(), to: target, at: now };
      tickHaptic();
      jumpToPrompt(target);
    },
    [activePrompt, jumpToPrompt, promptSeqs],
  );
  const stepPrevious = useCallback(() => step("previous"), [step]);
  const stepNext = useCallback(() => step("next"), [step]);

  // Scrub: the drag's start index and the prompt under the thumb, kept off the gesture's deps so
  // a re-render mid-drag (a streamed delta) never recreates the gesture and cancels the scrub.
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const scrubRef = useRef<{ start: number; current: number } | null>(null);
  const suppressNextPressRef = useRef(false);
  const latestRef = useRef({ prompts, activeIndex, jumpToPrompt });
  latestRef.current = { prompts, activeIndex, jumpToPrompt };

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-6, 6])
        .runOnJS(true)
        .onStart(() => {
          const { prompts: current, activeIndex: active } = latestRef.current;
          const start = scrubStartIndex(active, current.length);
          scrubRef.current = { start, current: start };
          suppressNextPressRef.current = true;
          setScrubIndex(start);
        })
        .onUpdate((event) => {
          const scrub = scrubRef.current;
          if (!scrub) return;
          const count = latestRef.current.prompts.length;
          const next = scrubTargetIndex({
            startIndex: scrub.start,
            count,
            dy: event.translationY,
            step: scrubStepPx(count),
          });
          if (next === scrub.current) return;
          scrub.current = next;
          tickHaptic();
          setScrubIndex(next);
        })
        // A cancelled drag (the system took the touch) and one released back on its start
        // prompt jump nowhere.
        .onEnd((_event, success) => {
          const scrub = scrubRef.current;
          if (!success || !scrub || scrub.current === scrub.start) return;
          const target = latestRef.current.prompts[scrub.current];
          if (target) latestRef.current.jumpToPrompt(target.seq);
        })
        .onFinalize(() => {
          scrubRef.current = null;
          setScrubIndex(null);
          // The press synthesized from the same release comes after this; skip it once.
          setTimeout(() => {
            suppressNextPressRef.current = false;
          }, 0);
        }),
    [],
  );

  const handleCounterPress = useCallback(() => {
    if (suppressNextPressRef.current) {
      suppressNextPressRef.current = false;
      return;
    }
    onOpenList();
  }, [onOpenList]);

  const containerStyle = useMemo(
    () => [styles.container, { bottom: bottomOffset + (48 - PILL_HEIGHT) / 2 }],
    [bottomOffset],
  );
  const bubbleStyle = useMemo(
    () => [styles.bubbleContainer, { bottom: bottomOffset + 48 + 8 }],
    [bottomOffset],
  );
  const scrubPrompt = scrubIndex === null ? undefined : prompts[scrubIndex];

  return (
    <>
      {scrubPrompt && scrubIndex !== null ? (
        <View style={bubbleStyle} pointerEvents="none" testID="prompt-pill-scrub-bubble">
          <View style={styles.bubble}>
            <Text style={styles.bubbleText} numberOfLines={2}>
              <Text style={styles.bubbleNumber}>{`${scrubIndex + 1} of ${prompts.length}: `}</Text>
              {singleLinePreview(scrubPrompt.preview)}
            </Text>
          </View>
        </View>
      ) : null}
      <View style={containerStyle} pointerEvents="box-none">
        <View style={styles.pill} testID="prompt-pill">
          <PressHighlight
            style={styles.arrow}
            highlightStyle={styles.pressed}
            onPress={stepPrevious}
            disabled={previousSeq === null}
            accessibilityRole="button"
            accessibilityLabel="Previous prompt"
            accessibilityState={previousSeq === null ? DISABLED_STATE : ENABLED_STATE}
            hitSlop={4}
            testID="prompt-pill-previous"
          >
            {previousSeq === null ? (
              <ThemedChevronUp size={ARROW_ICON_SIZE} uniProps={disabledIconColor} />
            ) : (
              <ThemedChevronUp size={ARROW_ICON_SIZE} uniProps={iconColor} />
            )}
          </PressHighlight>
          <GestureDetector gesture={panGesture}>
            <PressHighlight
              style={styles.counter}
              highlightStyle={styles.pressed}
              onPress={handleCounterPress}
              accessibilityRole="button"
              accessibilityLabel="List your prompts"
              accessibilityHint="Drag up or down to scrub through your prompts"
              testID="prompt-pill-counter"
            >
              <View style={styles.counterRow}>
                {pendingJumpSeq !== null && scrubIndex === null ? (
                  <ThemedLoadingSpinner
                    size="small"
                    uniProps={spinnerColor}
                    accessibilityLabel="Loading the prompt"
                  />
                ) : null}
                <Text style={styles.counterText} numberOfLines={1}>
                  {promptPillCounterLabel(scrubIndex ?? activeIndex, prompts.length)}
                </Text>
              </View>
            </PressHighlight>
          </GestureDetector>
          <PressHighlight
            style={styles.arrow}
            highlightStyle={styles.pressed}
            onPress={stepNext}
            disabled={nextSeq === null}
            accessibilityRole="button"
            accessibilityLabel="Next prompt"
            accessibilityState={nextSeq === null ? DISABLED_STATE : ENABLED_STATE}
            hitSlop={4}
            testID="prompt-pill-next"
          >
            {nextSeq === null ? (
              <ThemedChevronDown size={ARROW_ICON_SIZE} uniProps={disabledIconColor} />
            ) : (
              <ThemedChevronDown size={ARROW_ICON_SIZE} uniProps={iconColor} />
            )}
          </PressHighlight>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  // A zero-width column at the pane's centre line; the pill hangs to its right, clear of the
  // jump-to-latest button and of both screen edges (Android's back gesture owns them).
  container: {
    position: "absolute",
    left: "50%",
    marginLeft: PILL_OFFSET_FROM_CENTER,
    height: PILL_HEIGHT,
  },
  pill: {
    height: PILL_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: PILL_HEIGHT / 2,
    backgroundColor: theme.colors.surface2,
    ...theme.shadow.sm,
  },
  arrow: {
    width: 36,
    height: PILL_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    backgroundColor: theme.colors.surface3,
  },
  counter: {
    minWidth: 48,
    height: PILL_HEIGHT,
    paddingHorizontal: theme.spacing[1],
    alignItems: "center",
    justifyContent: "center",
  },
  counterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  counterText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
  },
  bubbleContainer: {
    position: "absolute",
    left: theme.spacing[6],
    right: theme.spacing[6],
    alignItems: "center",
  },
  bubble: {
    maxWidth: 420,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.border,
    ...theme.shadow.sm,
  },
  bubbleText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  bubbleNumber: {
    fontWeight: theme.fontWeight.medium,
    fontVariant: ["tabular-nums"],
  },
}));
