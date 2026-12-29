// YPaseo fork: see YPASEO.md. Renders a gloss block (gloss.ts): the sentence with its play buttons,
// its IPA, its translation, then the words, which wrap onto new rows. Pressing a word speaks it, and
// holding it marks it to be asked about (word-question.ts).
import { memo, useCallback, useMemo, type ReactNode } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { Square, Volume2 } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { isNative } from "@/constants/platform";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { PressHighlight } from "@/components/ui/press-highlight";
import {
  deriveIdentityColorName,
  IDENTITY_COLOR_NAMES,
  identityForeground,
} from "@/styles/identity-colors";
import type { Theme } from "@/styles/theme";
import {
  parseGloss,
  parseGlossFence,
  unbrokenIpa,
  type Gloss,
  type GlossMode,
  type GlossFence,
  type GlossWord,
} from "./gloss";
import { useCheckedIpa } from "./checked-ipa";
import { cardPressGuard } from "./card-press";
import { mainAction, nextWord, uncover } from "./card-state";
import { useOpenedCard } from "./opened-cards";
import { spokenText, spokenWord } from "./say-link";
import type { SpeechSpeed } from "./types";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";
import { useWordHold } from "./word-hold";
import { useGrammarQuestion, useIsAsked, useToggleWordQuestion } from "./word-question";

const PLAYING_LINE = { ...speechDataSet.line, ...speechDataSet.playing } as const;
const PARAGRAPH = { paseoMarkdownTag: "p" } as const;
const COVERED = { ...speechDataSet.control, ...markdownCopyDataSet.ignore } as const;

function useCardControls(gloss: Gloss, language: string, mode: GlossMode) {
  const { card, setCard, key } = useOpenedCard(mode, gloss.sentence);
  const { allow, wordId } = useMemo(
    () => ({
      allow: cardPressGuard(),
      wordId: (index: number) => `${key}:${index}`,
    }),
    [key],
  );
  const speak = useSpeak(language);
  const action = mainAction(card, gloss, mode);
  const press = useCallback(
    (control: number | "main" | "text", event: GestureResponderEvent, shift = false) => {
      const main = action === "next" ? nextWord(card, gloss) : action;
      const step = control === "main" ? main : control;
      if (step === null) return;
      const updated = mode === "open" ? card : uncover(card, gloss, step);
      if (!allow(control, event.nativeEvent, mainAction(updated, gloss, mode) !== action)) return;
      if (updated !== card) setCard(updated);
      if (typeof step === "number") {
        speak(
          spokenWord(gloss.words[step]!.word),
          shift ? "natural" : "slow",
          updated !== card,
          wordId(step),
        );
      }
    },
    [action, card, gloss, mode, allow, setCard, speak, wordId],
  );
  const onMain = useCallback((event: GestureResponderEvent) => press("main", event), [press]);
  const onTranslation = useCallback(
    (event: GestureResponderEvent) => {
      if (isSelecting() || !allow("main", event.nativeEvent, true)) return;
      setCard(uncover(card, gloss, card.translation ? "cover" : "translate"));
    },
    [allow, card, gloss, setCard],
  );
  const onText = useCallback((event: GestureResponderEvent) => press("text", event), [press]);
  return { card, allow, action, press, onMain, onText, onTranslation, wordId };
}

/** Selecting text with the mouse ends in a click too. */
const isSelecting = () => !isNative && window.getSelection()?.isCollapsed === false;

export const GlossCard = memo(function GlossCard({
  code,
  language,
  mode,
}: { code: string } & GlossFence) {
  const written = useMemo(() => parseGloss(code, language, mode), [code, language, mode]);
  const { gloss, isIpaComing } = useCheckedIpa(written, language);
  const spoken = spokenText(gloss.sentence);
  const { card, allow, action, press, onMain, onText, onTranslation, wordId } = useCardControls(
    gloss,
    language,
    mode,
  );
  usePreparedSpeech(useCallback(() => [{ text: spoken, language }], [spoken, language]));
  const readText = useCallback(() => spoken, [spoken]);
  const playing = useSpokenSpeed(readText, language) !== null;
  const listening = mode === "hidden";

  const showText = action !== "next";
  const reveal = action ? <RevealButton label={SPEECH_TEXT[action]} onPress={onMain} /> : null;
  const { speaker } = gloss;
  const cardStyle = useMemo(() => [styles.card, speaker && speakerStyles(speaker).card], [speaker]);
  const nameStyle = useMemo(
    () => (speaker ? [styles.speaker, speakerStyles(speaker).name] : null),
    [speaker],
  );
  const inlineSentence = useMemo(() => [styles.sentence, styles.inline], []);
  const sentence = showText ? (
    <Text
      selectable
      style={listening ? styles.sentence : inlineSentence}
      dataSet={speaker ? undefined : PARAGRAPH}
    >
      {gloss.sentence}
    </Text>
  ) : null;
  const header = (
    <View style={styles.header}>
      <View style={styles.controls} dataSet={markdownCopyDataSet.ignore}>
        <PlayButton text={spoken} language={language} speed="slow" allow={allow} />
        <PlayButton text={spoken} language={language} speed="natural" allow={allow} />
      </View>
      {listening ? reveal : sentence}
      {!showText ? <RevealButton small label={SPEECH_TEXT.showText} onPress={onText} /> : null}
    </View>
  );
  const words = (
    <View
      style={listening ? styles.wordsBetween : styles.words}
      dataSet={markdownCopyDataSet.ignore}
    >
      {gloss.words.map((word, index) => {
        const seen = card.words[index];
        const count = seen?.pieces ?? 0;
        const covered = !showText && count < word.pieces.length;
        return (
          <WordCell
            // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
            key={index}
            word={word}
            covered={covered ? SPEECH_TEXT.covered(index, gloss.words.length) : null}
            prefix={covered ? word.pieces.slice(0, count).join("") : ""}
            sentence={gloss.sentence}
            language={language}
            showMeaning={mode === "open" || Boolean(seen?.meaning) || !spokenWord(word.word)}
            wordId={wordId(index)}
            index={index}
            onPress={press}
            allow={allow}
          />
        );
      })}
      <GrammarToggle
        sentence={gloss.sentence}
        uncovered={showText}
        seen={card.everText}
        allow={allow}
      />
    </View>
  );
  return (
    <View
      style={cardStyle}
      testID="gloss-card"
      dataSet={playing ? PLAYING_LINE : speechDataSet.line}
    >
      <View style={styles.spokenBy} dataSet={showText && speaker ? PARAGRAPH : undefined}>
        {speaker ? (
          <Text
            selectable
            style={nameStyle}
            testID="gloss-speaker"
            dataSet={showText ? undefined : markdownCopyDataSet.ignore}
          >
            {`${speaker}: `}
          </Text>
        ) : null}
        {header}
        {listening ? words : null}
        {listening ? sentence : null}
      </View>
      {showText ? <SentenceIpa ipa={gloss.ipa} isComing={isIpaComing} /> : null}
      {showText ? (
        <Translation
          text={gloss.translation}
          mode={mode}
          opened={card.translation}
          onPress={onTranslation}
        />
      ) : null}
      {!listening ? words : null}
    </View>
  );
});

/** As wide as the text word by word, so that it breaks into the same lines, but not readable. */
function scrambled(text: string): string {
  return text.replace(/\S+/gu, (word) => Array.from(word).toSorted().join(""));
}

/** Covered it takes the same room, so that nothing moves when a press uncovers it. */
function Translation({
  text,
  mode,
  opened,
  onPress,
}: {
  text: string;
  mode: GlossMode;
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
        dataSet={PARAGRAPH}
        testID="gloss-translation"
      >
        {text}
      </Text>
    );
  }
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={mode === "quiz" ? SPEECH_TEXT.quiz : SPEECH_TEXT.translate}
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

function SentenceIpa({ ipa, isComing }: { ipa: string; isComing: boolean }) {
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

/** A gloss block outside the native text view, which cannot draw one itself. */
export function GlossSegment({ code, language }: { code: string; language?: string }) {
  const fence = useMemo(() => parseGlossFence(language), [language]);
  return fence ? <GlossCard code={code} {...fence} /> : null;
}

function PlayButton({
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

function RevealButton({
  label,
  small = false,
  onPress,
}: {
  label: string;
  small?: boolean;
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
      testID={small ? "gloss-show-text" : "gloss-reveal"}
    >
      <Text style={small ? styles.secondary : styles.reveal}>{label}</Text>
    </PressHighlight>
  );
}

const DOTS = "···";

function WordCell({
  wordId,
  word,
  covered,
  prefix,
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
  prefix: string;
  sentence: string;
  language: string;
  showMeaning: boolean;
  index: number;
  onPress: (index: number, event: GestureResponderEvent, shift: boolean) => void;
  allow: ReturnType<typeof cardPressGuard>;
}) {
  const spoken = spokenWord(word.word);
  const readText = useCallback(() => spoken, [spoken]);
  const speed = useSpokenSpeed(readText, language, wordId);
  const asked = useIsAsked(readText, sentence);
  const marked = !covered && asked;
  const toggleMark = useToggleWordQuestion();
  const mark = useCallback(
    (event: { nativeEvent: { pageX: number; pageY: number } }) => {
      if (!covered && allow(index, event.nativeEvent)) toggleMark(spoken, sentence);
    },
    [covered, allow, index, toggleMark, spoken, sentence],
  );
  const { consume, ...hold } = useWordHold(mark);
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (consume()) return;
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Partial<
        Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">
      >;
      if (metaKey || ctrlKey) mark(event);
      else onPress(index, event, Boolean(shiftKey || speed === "natural"));
    },
    [consume, mark, onPress, index, speed],
  );
  const style = useCallback(
    (state: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.word,
      state.hovered ? styles.highlighted : null,
      marked && styles.wordMarked,
      speed && styles.wordPlaying,
    ],
    [marked, speed],
  );
  const reveals = Boolean(covered || (!showMeaning && word.meaning));
  const meaning = reveals ? DOTS : word.meaning;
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
      ? [covered, prefix]
      : [word.word, showMeaning ? word.meaning : "", marked ? SPEECH_TEXT.marked : ""]
  )
    .filter(Boolean)
    .join(", ");
  return (
    <Markable marked={marked} testID="gloss-word-mark">
      <PressHighlight
        highlightStyle={styles.highlighted}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={covered ? undefined : hint}
        disabled={!spoken}
        onPress={press}
        {...hold}
        style={style}
        dataSet={dataSet}
        testID="gloss-word"
      >
        <Text style={styles.wordText}>{covered ? prefix + DOTS : word.word || " "}</Text>
        <Text style={styles.wordIpa}>{covered ? " " : unbrokenIpa(word.ipa) || " "}</Text>
        <Text style={styles.wordMeaning}>{meaning || " "}</Text>
      </PressHighlight>
    </Markable>
  );
}

/**
 * A box of the wrapping row, whose badge hangs over its corner. The badge stands beside the button:
 * on Android a button clips what it holds (press-highlight.android.tsx).
 */
function Markable({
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
function GrammarToggle({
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
function speakerStyles(speaker: string) {
  const color = deriveIdentityColorName(speaker.toLowerCase());
  return { name: speakerSheet[`${color}Name`], card: speakerSheet[`${color}Card`] };
}

const styles = StyleSheet.create((theme) => ({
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
  inline: { flex: 1 },
  sentence: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: Math.round(theme.fontSize.content * 1.15),
    lineHeight: 28,
    fontWeight: theme.fontWeight.medium,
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
  covered: { color: "transparent", userSelect: "none" },
  cover: { backgroundColor: theme.colors.surface3, borderRadius: theme.borderRadius.sm },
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
const GRAMMAR_OFF = [styles.grammarText, styles.off];
