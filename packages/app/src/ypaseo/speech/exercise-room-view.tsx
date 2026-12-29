// YPaseo fork: see YPASEO.md. The phone's chat list, which comes down again while the reader writes
// in an exercise that the open keyboard would lift off the screen (exercise-room.ts). It moves as a
// whole, so its scroll place and its hold on the end stay as they are.
import type { LegendListRef } from "@legendapp/list/react-native";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { View, type ScrollView } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import { useStableEvent } from "@/hooks/use-stable-event";
import { measureInWindow, useTargetKeyboardLift } from "@/keyboard/shift";
import { roomFor } from "./exercise-room";

interface Writing {
  exercise: RefObject<View | null>;
  box: RefObject<EditingTextInputHandle | null>;
}

interface Room {
  enter: (writing: Writing) => void;
  leave: (box: Writing["box"]) => void;
  /** The reader types in the box. */
  typed: () => void;
  /** The exercise changed its height. */
  resized: () => void;
}

const NO_ROOM: Room = { enter: () => {}, leave: () => {}, typed: () => {}, resized: () => {} };
const RoomContext = createContext(NO_ROOM);

/** Does nothing in the web app, where the browser scrolls to the box. */
export const useExerciseRoom = () => useContext(RoomContext);

const MOVE = { duration: 200 };

export function ExerciseRoom({
  listRef,
  header,
  children,
}: {
  listRef: RefObject<LegendListRef | null>;
  header: number;
  children: ReactNode;
}) {
  const keyboard = useTargetKeyboardLift();
  const frame = useRef<View>(null);
  const writing = useRef<Writing | null>(null);
  const lowered = useSharedValue(0);
  const fit = useStableEvent(async (resized = false) => {
    const now = writing.current;
    const box = now?.box.current?.getNativeRef() as View | null | undefined;
    if (!keyboard || !frame.current || !now?.exercise.current || !box) {
      lowered.value = withTiming(0, MOVE);
      return;
    }
    const [list, exercise, field] = await Promise.all([
      measureInWindow(frame.current),
      measureInWindow(now.exercise.current),
      measureInWindow(box),
    ]);
    if (writing.current !== now || !list || !exercise || !field) return;
    const top = exercise.y - list.y;
    const { lower, scroll, fits } = roomFor({
      top,
      bottom: top + exercise.height,
      boxBottom: field.y - list.y + field.height,
      listHeight: list.height,
      header,
      keyboard,
    });
    // Help that needs the box's place was asked for: typing brings the box back.
    if (resized && !fits) return;
    lowered.value = withTiming(lower, MOVE);
    if (scroll === 0 || !listRef.current) return;
    const view = listRef.current.getNativeScrollRef() as ScrollView | undefined;
    view?.scrollTo({ y: listRef.current.getState().scroll + scroll, animated: true });
  });
  useEffect(() => void fit(), [fit, keyboard]);
  const room = useMemo<Room>(
    () => ({
      enter: (next) => {
        writing.current = next;
        void fit();
      },
      leave: (box) => {
        // The next box takes the focus a moment later.
        setTimeout(() => {
          if (writing.current?.box !== box) return;
          writing.current = null;
          void fit();
        }, 100);
      },
      typed: () => void fit(),
      resized: () => {
        // The list keeps its end in place first.
        if (writing.current) setTimeout(() => void fit(true), 100);
      },
    }),
    [fit],
  );
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: lowered.value }] }));
  const frameStyle = useMemo(() => [FILL, style], [style]);
  return (
    <View style={CLIP}>
      <Animated.View ref={frame} style={frameStyle}>
        <RoomContext.Provider value={room}>{children}</RoomContext.Provider>
      </Animated.View>
    </View>
  );
}

const FILL = { flex: 1 } as const;
// What comes down must not show around the composer.
const CLIP = { flex: 1, overflow: "hidden" } as const;
