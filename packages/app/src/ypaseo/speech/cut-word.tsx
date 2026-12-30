// YPaseo fork: see YPASEO.md. A word whose parts have meanings of their own (`Haus·tür` above
// `house·door = front door`, gloss.ts). Each part is a button: on a listening card the first press
// shows how it is written and said, the next one what it means. The bar below them is the whole word:
// what it means, which opens apart from its parts, and how it is said, if that is not known part by
// part.
import { useCallback, useMemo } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { unbrokenIpa, type GlossWord } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import { DOTS, GROUP, Markable, styles, useWordMark, type Mark } from "./card-parts";
import type { cardPressGuard } from "./card-press";
import type { CardState } from "./card-state";
import { SPEECH_TEXT, speechDataSet, useSpokenSpeed } from "./use-speech";
import { useWordHold } from "./word-hold";
import { Segment, segmentStyles, type Press } from "./word-segments";

type Keys = Partial<Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">>;

interface CutWordProps {
  word: GlossWord;
  /** The meanings of its pieces. */
  meanings: readonly string[];
  /** What the reader opened of it. */
  seen: CardState["words"][string] | undefined;
  /** The card shows all of its text, and also all meanings. */
  showText: boolean;
  showMeanings: boolean;
  /** What a covered part is called. */
  coveredLabel: string;
  sentence: string;
  language: string;
  wordId: string;
  index: number;
  onPress: (
    index: number,
    event: GestureResponderEvent,
    shift: boolean,
    piece: number | "whole",
  ) => void;
  allow: ReturnType<typeof cardPressGuard>;
}

/** What each part shows. */
function partsOf({ word, meanings, seen, showText, showMeanings }: CutWordProps) {
  // Where only the pronunciation of the whole word is known, it stands in the bar.
  const ipaInParts = Boolean(word.pieceIpa) || !word.ipa;
  const parts = word.pieces.map((piece, place) => {
    const isRead = showText || Boolean(seen?.pieces.includes(place));
    const isKnown = showMeanings || Boolean(seen?.pieceMeanings?.includes(place));
    const meaning = meanings[place]!;
    return {
      text: isRead ? piece.trim() : null,
      ipa: ipaInParts ? (word.pieceIpa?.[place] ?? "") : undefined,
      meaning: meaning && !isKnown ? DOTS : meaning,
      opensMeaning: isRead && Boolean(meaning) && !isKnown,
    };
  });
  return { parts, ipaInParts, covered: parts.some(({ text }) => text === null) };
}

export function CutWord(props: CutWordProps) {
  const { word, seen, showMeanings, coveredLabel, sentence, language, wordId, index } = props;
  const { onPress, allow } = props;
  const { parts, ipaInParts, covered } = partsOf(props);
  const spoken = spokenWord(word.word);
  const readText = useCallback(() => spoken, [spoken]);
  const speed = useSpokenSpeed(readText, language, wordId);
  const { marked, mark } = useWordMark(spoken, sentence, { covered, index, allow });
  const opensWhole = Boolean(word.meaning) && !showMeanings && !seen?.meaning;
  const reveals = covered || opensWhole || parts.some(({ opensMeaning }) => opensMeaning);
  const press = useCallback<Press>(
    (event, shift, piece) => onPress(index, event, shift || speed === "natural", piece),
    [index, onPress, speed],
  );
  const pressWhole = useCallback(
    (event: GestureResponderEvent, shift: boolean) =>
      onPress(index, event, shift || speed === "natural", "whole"),
    [index, onPress, speed],
  );
  // Its buttons cover it. The keyboard's marks come here (evil/commands/speech.web.ts).
  const pressBox = useCallback(
    (event: GestureResponderEvent) => {
      if ((event.nativeEvent as Keys).metaKey) mark(event);
    },
    [mark],
  );
  const style = useMemo(
    () => [styles.word, styles.segmented, marked && styles.wordMarked, speed && styles.wordPlaying],
    [marked, speed],
  );
  const dataSet = useMemo(
    () => ({
      ...speechDataSet.control,
      ...(speed ? speechDataSet.playing : {}),
      ...(reveals ? { ypaseoReveal: "true" } : {}),
      ...(covered ? { ypaseoCovered: "true" } : {}),
    }),
    [speed, reveals, covered],
  );
  const name = covered ? coveredLabel : word.word;
  return (
    <Markable marked={marked} testID="gloss-word-mark">
      <PressHighlight
        {...GROUP}
        accessibilityLabel={[name, marked && SPEECH_TEXT.marked].filter(Boolean).join(", ")}
        onPress={pressBox}
        style={style}
        dataSet={dataSet}
        testID="gloss-word"
      >
        <View style={segmentStyles.row}>
          {parts.map((part, place) => (
            <Segment
              // eslint-disable-next-line react/no-array-index-key -- a part can occur twice
              key={place}
              {...part}
              label={coveredLabel}
              index={place}
              count={parts.length}
              onPress={press}
              onMark={mark}
            />
          ))}
        </View>
        <WholeWord
          name={name}
          ipa={ipaInParts ? null : (!covered && unbrokenIpa(word.ipa)) || " "}
          text={opensWhole ? null : word.meaning}
          onPress={pressWhole}
          onMark={mark}
        />
      </PressHighlight>
    </Markable>
  );
}

function WholeWord({
  name,
  ipa,
  text,
  onPress,
  onMark,
}: {
  name: string;
  /** Null where the parts have theirs. */
  ipa: string | null;
  /** Null while it is covered. */
  text: string | null;
  onPress: (event: GestureResponderEvent, shift: boolean) => void;
  onMark: Mark;
}) {
  const { consume, ...hold } = useWordHold(onMark);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (consume()) return;
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Keys;
      if (metaKey || ctrlKey) onMark(event);
      else onPress(event, Boolean(shiftKey));
    },
    [consume, onMark, onPress],
  );
  const dataSet = useMemo(
    () => ({ ...speechDataSet.control, ...(text === null ? { ypaseoReveal: "true" } : {}) }),
    [text],
  );
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${text ?? SPEECH_TEXT.whole}`}
      onPress={press}
      {...hold}
      style={barStyle}
      dataSet={dataSet}
      testID="gloss-whole"
    >
      {ipa === null ? null : <Text style={BAR_IPA}>{ipa}</Text>}
      <Text style={BAR_TEXT}>{(text ?? DOTS) || " "}</Text>
    </PressHighlight>
  );
}

function barStyle({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return [barStyles.bar, hovered && styles.highlighted];
}

const barStyles = StyleSheet.create((theme) => ({
  bar: {
    flexGrow: 1,
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  text: { textAlign: "center" },
}));

const BAR_IPA = [styles.wordIpa, barStyles.text];
const BAR_TEXT = [styles.wordMeaning, barStyles.text];
