// YPaseo fork: see YPASEO.md. What the box of a word (WordCell in card-parts.tsx) holds when the word
// was cut into parts without a meaning for each (those are in cut-word.tsx): a segment for each part.
// On a listening card a covered one opens with its own press. Once all are open, the box is a button
// like any other, and still shows its segments.
import { useCallback, useMemo } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { DOTS, styles, type Mark } from "./card-parts";
import { unbrokenIpa, type GlossWord } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import { SPEECH_TEXT, speechDataSet, useSpokenSpeed } from "./use-speech";
import { useWordHold } from "./word-hold";

export type Press = (event: GestureResponderEvent, shift: boolean, piece: number) => void;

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
          <View key={index} style={segmentStyles.segment}>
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

/** One part of a word as a button. */
export function Segment({
  text,
  ipa,
  meaning,
  opensMeaning = false,
  label,
  index,
  count,
  onPress,
  onMark = nothing,
}: {
  /** Null while it is covered. */
  text: string | null;
  ipa: string | undefined;
  /** Of this part alone, or dots; undefined where the block gives none. */
  meaning?: string;
  /** The next press shows it. */
  opensMeaning?: boolean;
  label: string;
  index: number;
  count: number;
  onPress: Press;
  /** Of the whole word, once it can be marked. A hold is no press before that either. */
  onMark?: Mark;
}) {
  const { consume, ...hold } = useWordHold(onMark);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (consume()) return;
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Partial<
        Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">
      >;
      if (metaKey || ctrlKey) onMark(event);
      else onPress(event, Boolean(shiftKey), index);
    },
    [consume, index, onMark, onPress],
  );
  const style = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      segmentStyles.segment,
      meaning !== undefined && styles.underAll,
      hovered && styles.highlighted,
    ],
    [meaning],
  );
  const dataSet = useMemo(
    () => ({
      ...speechDataSet.control,
      ...(text === null ? { ypaseoCovered: "true" } : {}),
      ...(opensMeaning ? { ypaseoReveal: "true" } : {}),
    }),
    [opensMeaning, text],
  );
  const known = opensMeaning ? "" : meaning;
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={[text ?? label, SPEECH_TEXT.part(index, count), text && known]
        .filter(Boolean)
        .join(", ")}
      onPress={press}
      {...hold}
      style={style}
      dataSet={dataSet}
      testID="gloss-piece"
    >
      <SegmentText text={text ?? DOTS} ipa={text === null && ipa !== undefined ? "" : ipa} />
      {meaning === undefined ? null : <Text style={styles.wordMeaning}>{meaning || " "}</Text>}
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

export const segmentStyles = StyleSheet.create((theme) => ({
  row: { flexDirection: "row", flexWrap: "wrap" },
  // Too wide for one row they wrap. The box hides the outer lines, which lie under its border.
  segment: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 44,
    marginLeft: -1,
    marginTop: -1,
    borderLeftWidth: 1,
    borderTopWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing[2],
    paddingTop: theme.spacing[1],
  },
}));

export const WHOLE_IPA = [styles.wordIpa, styles.underSegments];
