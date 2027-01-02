// YPaseo fork: see YPASEO.md. What the word cards (gloss-card.tsx, exercise-card.tsx) are made of.
import { useCallback, useMemo, type ReactNode } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import Square from "lucide-react-native/icons/square";
import Volume2 from "lucide-react-native/icons/volume-2";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { isNative, isWeb } from "@/constants/platform";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { PressHighlight } from "@/components/ui/press-highlight";
import {
  deriveIdentityColorName,
  IDENTITY_COLOR_NAMES,
  identityForeground,
} from "@/styles/identity-colors";
import type { Theme } from "@/styles/theme";
import { unbrokenIpa, type GlossMode, type GlossWord } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import type { cardPressGuard } from "./card-press";
import { spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import type { SpeechSpeed } from "./types";
import { SPEECH_TEXT, speechDataSet, useSpeak, useSpokenSpeed } from "./use-speech";
import { useWordHold } from "./word-hold";
import { useGrammarQuestion, useIsAsked, useToggleWordQuestion } from "./word-question";

export const PLAYING_LINE = { ...speechDataSet.line, ...speechDataSet.playing } as const;
export const PARAGRAPH = { paseoMarkdownTag: "p" } as const;
const BUTTON = { accessibilityRole: "button" } as const;
/** Its buttons are inside it, for a screen reader too. */
export const GROUP = { role: "group", accessible: false, focusable: false } as const;
const COVERED = { ...speechDataSet.control, ...markdownCopyDataSet.ignore } as const;
const UNCOVERED = { ...speechDataSet.control, ...PARAGRAPH } as const;

/** As wide as the text word by word, so that it breaks into the same lines, but not readable. */
function scrambled(text: string): string {
  return text.replace(/\S+/gu, (word) => Array.from(word).sort().join(""));
}

/** Covered it takes the same room, so that nothing moves when a press uncovers it. */
export function Translation({
  text,
  mode,
  opened,
  label = mode === "quiz" ? SPEECH_TEXT.quiz : SPEECH_TEXT.translate,
  onPress,
}: {
  text: string;
  mode: GlossMode;
  label?: string;
  opened: boolean;
  onPress: (event: GestureResponderEvent) => void;
}) {
  if (!text) return null;
  const always = mode === "open";
  if (opened || always) {
    return (
      <Text
        selectable
        accessibilityHint={always ? undefined : SPEECH_TEXT.coverHint}
        onPress={always ? undefined : onPress}
        style={styles.translation}
        dataSet={always ? PARAGRAPH : UNCOVERED}
        testID="gloss-translation"
      >
        {text}
      </Text>
    );
  }
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={label}
      dataSet={COVERED}
      hitSlop={6}
      onPress={onPress}
      testID="gloss-translation"
    >
      <Text aria-hidden style={COVERED_TRANSLATION}>
        {scrambled(text)
          .split(/(\s+)/)
          .map((part, index) =>
            part.trim() ? (
              // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
              <Text key={index} style={styles.cover}>
                {part}
              </Text>
            ) : (
              part
            ),
          )}
      </Text>
    </PressHighlight>
  );
}

export function SentenceIpa({ ipa, isComing }: { ipa: string; isComing: boolean }) {
  if (ipa) {
    return (
      <Text selectable style={styles.ipa} dataSet={PARAGRAPH}>
        [{unbrokenIpa(ipa)}]
      </Text>
    );
  }
  // Its line stays free, so that the card does not jump.
  return isComing ? (
    <Text style={styles.ipa} dataSet={markdownCopyDataSet.ignore} testID="gloss-ipa-space">
      {" "}
    </Text>
  ) : null;
}

export function PlayButton({
  text,
  language,
  speed,
  allow,
}: {
  allow: ReturnType<typeof cardPressGuard>;
  text: string;
  language: string;
  speed: SpeechSpeed;
}) {
  const readText = useCallback(() => text, [text]);
  const playing = useSpokenSpeed(readText, language) === speed;
  const speak = useSpeak(language);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (allow(speed, event.nativeEvent)) speak(text, speed);
    },
    [allow, speak, text, speed],
  );
  const idle =
    speed === "slow" ? (
      <ThemedSpeaker size={18} />
    ) : (
      <Text style={styles.speed}>{SPEECH_TEXT.naturalShort}</Text>
    );
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={playing ? SPEECH_TEXT.stop : SPEECH_TEXT[speed]}
      disabled={!text}
      hitSlop={4}
      onPress={press}
      style={buttonStyle}
      dataSet={speechDataSet.control}
      testID={`gloss-play-${speed}`}
    >
      {playing ? <ThemedStop size={14} /> : idle}
    </PressHighlight>
  );
}

export function RevealButton({
  label,
  small = false,
  quiet = false,
  testID = small ? "gloss-show-text" : "gloss-reveal",
  onPress,
}: {
  label: string;
  testID?: string;
  /** Beside the main button, and pressed by a key of its own. */
  small?: boolean;
  /** The main button of a card whose text box matters more. */
  quiet?: boolean;
  onPress: (event: GestureResponderEvent) => void;
}) {
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      dataSet={markdownCopyDataSet.ignore}
      hitSlop={4}
      onPress={onPress}
      style={revealStyle}
      testID={testID}
    >
      <Text style={small || quiet ? styles.secondary : styles.reveal}>{label}</Text>
    </PressHighlight>
  );
}

export const DOTS = "···";

function WholeWord({ word }: { word: GlossWord | null }) {
  return (
    <>
      <Text style={styles.wordText}>{word ? word.word || " " : DOTS}</Text>
      <Text style={styles.wordIpa}>{(word && unbrokenIpa(word.ipa)) || " "}</Text>
    </>
  );
}

/** Marking a word to be asked about. A covered one cannot be: the draft would show it. */
export function useWordMark(
  word: string,
  sentence: string,
  { covered, index, allow }: WordPlace & { covered: boolean },
) {
  const readText = useCallback(() => word, [word]);
  const asked = useIsAsked(readText, sentence);
  const toggleMark = useToggleWordQuestion();
  const mark = useCallback<Mark>(
    (event) => {
      if (!covered && allow(index, event.nativeEvent)) toggleMark(word, sentence);
    },
    [covered, allow, index, toggleMark, word, sentence],
  );
  return { marked: !covered && asked, mark };
}

export type Mark = (event: { nativeEvent: { pageX: number; pageY: number } }) => void;

interface WordPlace {
  index: number;
  allow: ReturnType<typeof cardPressGuard>;
}

export function WordCell({
  wordId,
  word,
  covered,
  coveredMeaning = "",
  children,
  sentence,
  language,
  showMeaning,
  onPress,
  index,
  allow,
}: {
  wordId: string;
  word: GlossWord;
  covered: string | null;
  /** The meaning of a covered word, when that is not covered too. */
  coveredMeaning?: string;
  /** The text and pronunciation of a word cut into parts (word-segments.tsx). */
  children?: ReactNode;
  sentence: string;
  language: string;
  showMeaning: boolean;
  index: number;
  onPress: (index: number, event: GestureResponderEvent, shift: boolean) => void;
  allow: ReturnType<typeof cardPressGuard>;
}) {
  const segmented = Boolean(children);
  // Then its segments are the buttons.
  const isGroup = Boolean(covered && segmented);
  const spoken = spokenWord(word.word);
  const readText = useCallback(() => spoken, [spoken]);
  const speed = useSpokenSpeed(readText, language, wordId);
  const { marked, mark } = useWordMark(spoken, sentence, {
    covered: Boolean(covered),
    index,
    allow,
  });
  const { consume, ...hold } = useWordHold(mark);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (isGroup || consume()) return;
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Partial<
        Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">
      >;
      if (metaKey || ctrlKey) mark(event);
      else onPress(index, event, Boolean(shiftKey || speed === "natural"));
    },
    [isGroup, consume, mark, onPress, index, speed],
  );
  const style = useCallback(
    (state: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.word,
      segmented && styles.segmented,
      state.hovered && !isGroup ? styles.highlighted : null,
      marked && styles.wordMarked,
      speed && styles.wordPlaying,
    ],
    [isGroup, marked, segmented, speed],
  );
  const reveals = Boolean(covered || (!showMeaning && word.meaning));
  const meaning = (covered && coveredMeaning) || (reveals ? DOTS : word.meaning);
  const hint = marked ? SPEECH_TEXT.unmarkHint : SPEECH_TEXT.markHint;
  const dataSet = useMemo(
    () => ({
      ...speechDataSet.control,
      ...(speed ? speechDataSet.playing : {}),
      ...(reveals ? { ypaseoReveal: "true" } : {}),
      ...(covered ? { ypaseoCovered: "true" } : {}),
    }),
    [speed, reveals, covered],
  );
  const label = (
    covered
      ? [covered, coveredMeaning]
      : [word.word, showMeaning ? word.meaning : "", marked ? SPEECH_TEXT.marked : ""]
  )
    .filter(Boolean)
    .join(", ");
  return (
    <Markable marked={marked} testID="gloss-word-mark">
      <PressHighlight
        highlightStyle={styles.highlighted}
        {...(isGroup ? GROUP : BUTTON)}
        accessibilityLabel={label}
        accessibilityHint={covered ? undefined : hint}
        disabled={!spoken}
        onPress={press}
        {...(isGroup ? null : hold)}
        style={style}
        dataSet={dataSet}
        testID="gloss-word"
      >
        {children || <WholeWord word={covered ? null : word} />}
        <Text style={segmented ? MEANING_UNDER_SEGMENTS : styles.wordMeaning}>
          {meaning || " "}
        </Text>
      </PressHighlight>
    </Markable>
  );
}

/**
 * A box of the wrapping row, whose badge hangs over its corner. The badge stands beside the button:
 * on Android a button clips what it holds (press-highlight.android.tsx).
 */
export function Markable({
  marked,
  testID,
  children,
}: {
  marked: boolean;
  testID: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.box}>
      {children}
      {marked ? (
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={styles.mark}
          testID={testID}
        >
          <Text style={styles.markText}>?</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Asks for the grammar of the sentence. It speaks and opens nothing. */
export function GrammarToggle({
  sentence,
  uncovered,
  seen,
  allow,
}: {
  sentence: string;
  /** While the sentence is covered, the draft's pill would give it away. */
  uncovered: boolean;
  /** Whether the text was ever uncovered. Until then the card hides a mark another one made. */
  seen: boolean;
  allow: ReturnType<typeof cardPressGuard>;
}) {
  const [asked, toggle] = useGrammarQuestion(sentence);
  const marked = (uncovered || seen) && asked === true;
  const disabled = !uncovered && !marked;
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (allow("grammar", event.nativeEvent)) toggle();
    },
    [allow, toggle],
  );
  const style = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.grammar,
      hovered && !disabled && styles.highlighted,
      marked && styles.wordMarked,
    ],
    [marked, disabled],
  );
  const state = useMemo(() => ({ checked: marked, disabled }), [marked, disabled]);
  if (asked === null || !sentence) return null;
  return (
    <Markable marked={marked} testID="gloss-grammar-mark">
      <PressHighlight
        highlightStyle={styles.highlighted}
        accessibilityRole={isNative ? "togglebutton" : "button"}
        accessibilityLabel={SPEECH_TEXT.grammar}
        accessibilityHint={SPEECH_TEXT.grammarHint}
        accessibilityState={isNative ? state : undefined}
        aria-pressed={isNative ? undefined : marked}
        disabled={disabled}
        onPress={press}
        style={style}
        testID="gloss-grammar"
      >
        <Text style={disabled ? GRAMMAR_OFF : styles.grammarText}>
          {SPEECH_TEXT.grammar.replace(" ", "\n")}
        </Text>
      </PressHighlight>
    </Markable>
  );
}

function buttonStyle({ hovered }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.button, hovered && styles.highlighted];
}

function revealStyle(state: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.revealButton, state.hovered && styles.highlighted];
}

const accent = (theme: Theme) => ({ color: theme.colors.accentBright });
const ThemedSpeaker = withUnistyles(Volume2, accent);
const ThemedStop = withUnistyles(Square, (theme: Theme) => ({
  color: theme.colors.accentBright,
  fill: theme.colors.accentBright,
}));

const speakerSheet = StyleSheet.create((theme) =>
  Object.fromEntries(
    IDENTITY_COLOR_NAMES.flatMap((name) => {
      const color = identityForeground(name, theme.colorScheme);
      return [
        [`${name}Name`, { color }],
        [`${name}Card`, { borderLeftWidth: 3, borderLeftColor: color }],
      ];
    }),
  ),
);

/** The name is always written out too: ten colours cannot tell every speaker apart. */
export function speakerStyles(speaker: string) {
  // `Anna (thinks)` has Anna's colour.
  const name = speaker.replace(/\s*\([^()]*\)\s*$/, "") || speaker;
  const color = deriveIdentityColorName(name.toLowerCase());
  return { name: speakerSheet[`${color}Name`], card: speakerSheet[`${color}Card`] };
}

export const styles = StyleSheet.create((theme) => ({
  card: {
    gap: theme.spacing[2],
    padding: theme.spacing[3],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface1,
  },
  spokenBy: { gap: theme.spacing[1] },
  speaker: {
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  header: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2] },
  controls: { flexDirection: "row", gap: theme.spacing[1] },
  button: {
    width: 32,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
  },
  highlighted: { backgroundColor: theme.colors.surface3 },
  speed: { color: theme.colors.accentBright, fontSize: theme.fontSize.sm },
  revealButton: {
    minHeight: 28,
    flexShrink: 1,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
  },
  secondary: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  reveal: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  inline: { flex: 1, minWidth: 0 },
  sentence: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: Math.round(theme.fontSize.content * 1.15),
    lineHeight: 28,
    fontWeight: theme.fontWeight.medium,
    // A word longer than a phone is wide.
    ...(isWeb ? { overflowWrap: "anywhere" } : null),
  },
  ipa: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.content,
    lineHeight: Math.round(theme.fontSize.content * 1.5),
  },
  translation: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.content,
    lineHeight: Math.round(theme.fontSize.content * 1.4),
  },
  covered: { userSelect: "none" },
  // Android draws transparent letters in the usual colour, so they have the bar's.
  cover: {
    color: theme.colors.surface3,
    backgroundColor: theme.colors.surface3,
    borderRadius: theme.borderRadius.sm,
  },
  words: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  // On a listening card they stand between the buttons and the sentence.
  wordsBetween: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
    marginVertical: theme.spacing[1],
  },
  box: { maxWidth: "100%" },
  word: {
    flexGrow: 1,
    minWidth: 44,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface0,
  },
  // The segments reach the border, so that each is as large a target as it can be.
  segmented: { paddingHorizontal: 0, paddingVertical: 0, overflow: "hidden" },
  underSegments: { paddingHorizontal: theme.spacing[2] },
  underAll: { paddingBottom: theme.spacing[1] },
  // As narrow as a word, and as high as the words beside it.
  grammar: {
    flexGrow: 1,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
  },
  grammarText: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  off: { opacity: 0.5 },
  wordPlaying: { borderColor: theme.colors.accentBright },
  wordMarked: { borderColor: theme.colors.foreground, backgroundColor: theme.colors.surface2 },
  mark: {
    position: "absolute",
    top: -7,
    right: -7,
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: theme.colors.foreground,
  },
  markText: {
    color: theme.colors.surface0,
    fontSize: theme.fontSize.sm,
    lineHeight: 18,
    fontWeight: theme.fontWeight.semibold,
  },
  wordText: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  wordIpa: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  wordMeaning: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
  },
}));

const COVERED_TRANSLATION = [styles.translation, styles.covered];
export const MEANING_UNDER_SEGMENTS = [styles.wordMeaning, styles.underSegments, styles.underAll];
const GRAMMAR_OFF = [styles.grammarText, styles.off];
