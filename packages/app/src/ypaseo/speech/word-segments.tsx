// YPaseo fork: see YPASEO.md. What the box of a word (WordCell in card-parts.tsx) holds on a
// listening card when the word was cut into parts: a segment for each. A covered one opens with its
// own press. Once all are open, the box is a button like any other, and still shows its segments.
import { useCallback, useMemo } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { DOTS, styles } from "./card-parts";
import { unbrokenIpa, type GlossWord } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import { SPEECH_TEXT, speechDataSet, useSpokenSpeed } from "./use-speech";
import { useWordHold } from "./word-hold";

type Press = (event: GestureResponderEvent, shift: boolean, piece: number) => void;

/**
 * For a word whose parts are all open. Its pronunciation is that of the whole word: put together, the
 * parts can have a stress mark in another place.
 */
function OpenSegments({ word }: { word: GlossWord }) {
  return (
    <>
      <View style={segmentStyles.row}>
        {word.pieces.map((piece, index) => (
          // eslint-disable-next-line react/no-array-index-key -- a part can occur twice
          <View key={index} style={index ? SEGMENT : segmentStyles.segment}>
            <Text style={styles.wordText}>{piece.trim()}</Text>
          </View>
        ))}
      </View>
      <Text style={WHOLE_IPA}>{unbrokenIpa(word.ipa) || " "}</Text>
    </>
  );
}

interface CoveredWord {
  word: GlossWord;
  wordId: string;
  label: string;
  opened: readonly number[];
  language: string;
  index: number;
  onPress: (index: number, event: GestureResponderEvent, shift: boolean, piece: number) => void;
}

/** `covered` names the word while any part of it is. */
export function WordSegments({
  covered,
  ...word
}: Omit<CoveredWord, "label"> & { covered: string | null }) {
  return covered ? (
    <CoveredSegments {...word} label={covered} />
  ) : (
    <OpenSegments word={word.word} />
  );
}

/** While parts of the word are covered, each segment is a button of its own. */
function CoveredSegments({ word, wordId, label, opened, language, index, onPress }: CoveredWord) {
  const spoken = spokenWord(word.word);
  const readText = useCallback(() => spoken, [spoken]);
  const speed = useSpokenSpeed(readText, language, wordId);
  const press = useCallback<Press>(
    (event, shift, piece) => onPress(index, event, shift || speed === "natural", piece),
    [index, onPress, speed],
  );
  return (
    <>
      <View style={segmentStyles.row}>
        {word.pieces.map((piece, at) => (
          <Segment
            // eslint-disable-next-line react/no-array-index-key -- a part can occur twice
            key={at}
            text={opened.includes(at) ? piece.trim() : null}
            ipa={word.pieceIpa?.[at]}
            label={label}
            index={at}
            count={word.pieces.length}
            onPress={press}
          />
        ))}
      </View>
      {word.pieceIpa ? null : <Text style={WHOLE_IPA}> </Text>}
    </>
  );
}

function Segment({
  text,
  ipa,
  label,
  index,
  count,
  onPress,
}: {
  /** Null while it is covered. */
  text: string | null;
  ipa: string | undefined;
  label: string;
  index: number;
  count: number;
  onPress: Press;
}) {
  // A covered word cannot be marked, but a hold is not a press either.
  const { consume, ...hold } = useWordHold(nothing);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (consume()) return;
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Partial<
        Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">
      >;
      if (!metaKey && !ctrlKey) onPress(event, Boolean(shiftKey), index);
    },
    [consume, index, onPress],
  );
  const style = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      index ? SEGMENT : segmentStyles.segment,
      hovered && styles.highlighted,
    ],
    [index],
  );
  const dataSet = useMemo(
    () => ({ ...speechDataSet.control, ...(text === null ? { ypaseoCovered: "true" } : {}) }),
    [text],
  );
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={`${text ?? label}, ${SPEECH_TEXT.part(index, count)}`}
      onPress={press}
      {...hold}
      style={style}
      dataSet={dataSet}
      testID="gloss-piece"
    >
      <SegmentText text={text ?? DOTS} ipa={text === null && ipa !== undefined ? "" : ipa} />
    </PressHighlight>
  );
}

/** `ipa` is undefined where only the pronunciation of the whole word is known. */
function SegmentText({ text, ipa }: { text: string; ipa: string | undefined }) {
  return (
    <>
      <Text style={styles.wordText}>{text}</Text>
      {ipa === undefined ? null : <Text style={styles.wordIpa}>{unbrokenIpa(ipa) || " "}</Text>}
    </>
  );
}

const nothing = () => {};

const segmentStyles = StyleSheet.create((theme) => ({
  row: { flexDirection: "row", flexWrap: "wrap" },
  segment: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 44,
    paddingHorizontal: theme.spacing[2],
    paddingTop: theme.spacing[1],
  },
  divider: { borderLeftWidth: 1, borderLeftColor: theme.colors.border },
}));

const SEGMENT = [segmentStyles.segment, segmentStyles.divider];
const WHOLE_IPA = [styles.wordIpa, styles.underSegments];
