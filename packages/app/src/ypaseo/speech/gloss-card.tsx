// YPaseo fork: see YPASEO.md. Renders a gloss block (gloss.ts): the sentence with its play buttons,
// its IPA, its translation, then the words, which wrap onto new rows. Pressing a word speaks it, and
// holding it marks it to be asked about (word-question.ts).
import { memo, useCallback, useMemo } from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { Square, Volume2 } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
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
  type GlossFence,
  type GlossHides,
  type GlossWord,
} from "./gloss";
import { useCheckedIpa } from "./checked-ipa";
import { useOpenedPart } from "./opened-cards";
import { spokenText, spokenWord } from "./say-link";
import type { SpeechSpeed } from "./types";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";
import { useIsAsked, useToggleWordQuestion } from "./word-question";

const PLAYING_LINE = { ...speechDataSet.line, ...speechDataSet.playing } as const;
const PARAGRAPH = { paseoMarkdownTag: "p" } as const;

export const GlossCard = memo(function GlossCard({
  code,
  language,
  hides,
}: { code: string } & GlossFence) {
  const written = useMemo(() => parseGloss(code, language), [code, language]);
  const { gloss, isIpaComing } = useCheckedIpa(written, language);
  const spoken = spokenText(gloss.sentence);
  const [open, setOpen] = useOpenedPart({ hides, sentence: spoken });
  const toggleOpen = useCallback(() => setOpen(!open), [open, setOpen]);
  usePreparedSpeech(useCallback(() => [{ text: spoken, language }], [spoken, language]));
  const readText = useCallback(() => spoken, [spoken]);
  const playing = useSpokenSpeed(readText, language) !== null;
  const showText = open || hides !== "text";
  const showMeaning = open || hides === "nothing";
  const reveal =
    hides === "nothing" ? null : <RevealButton hides={hides} open={open} onPress={toggleOpen} />;
  const { speaker } = gloss;
  const cardStyle = useMemo(() => [styles.card, speaker && speakerStyles(speaker).card], [speaker]);
  const nameStyle = useMemo(
    () => (speaker ? [styles.speaker, speakerStyles(speaker).name] : null),
    [speaker],
  );
  const header = (
    <View style={styles.header}>
      <View style={styles.controls} dataSet={markdownCopyDataSet.ignore}>
        <PlayButton text={spoken} language={language} speed="slow" />
        <PlayButton text={spoken} language={language} speed="natural" />
      </View>
      {showText ? (
        <Text selectable style={styles.sentence} dataSet={speaker ? undefined : PARAGRAPH}>
          {gloss.sentence}
        </Text>
      ) : null}
      {showText ? null : reveal}
    </View>
  );
  return (
    <View
      style={cardStyle}
      testID="gloss-card"
      dataSet={playing ? PLAYING_LINE : speechDataSet.line}
    >
      {speaker ? (
        // One paragraph, so that a copy reads "Anna: Guten Morgen!".
        <View style={styles.spokenBy} dataSet={showText ? PARAGRAPH : markdownCopyDataSet.ignore}>
          <Text selectable style={nameStyle} testID="gloss-speaker">
            {`${speaker}: `}
          </Text>
          {header}
        </View>
      ) : (
        header
      )}
      {showText ? <SentenceIpa ipa={gloss.ipa} isComing={isIpaComing} /> : null}
      {showText && (gloss.translation || reveal) ? (
        // The reveal button stands where the translation will be.
        <View style={styles.translationRow}>
          {showMeaning && gloss.translation ? (
            <Text selectable style={styles.translation} dataSet={PARAGRAPH}>
              {gloss.translation}
            </Text>
          ) : null}
          {reveal}
        </View>
      ) : null}
      {showText ? (
        // The words repeat the sentence, so a copied card carries the lines above and not them.
        <View style={styles.words} dataSet={markdownCopyDataSet.ignore}>
          {gloss.words.map((word, index) => (
            <WordCell
              // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
              key={index}
              word={word}
              index={index}
              sentence={gloss.sentence}
              hides={hides}
              language={language}
              showMeaning={showMeaning}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
});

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
}: {
  text: string;
  language: string;
  speed: SpeechSpeed;
}) {
  const readText = useCallback(() => text, [text]);
  const playing = useSpokenSpeed(readText, language) === speed;
  const speak = useSpeak(language);
  const press = useCallback(() => speak(text, speed), [speak, text, speed]);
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
  hides,
  open,
  onPress,
}: {
  hides: GlossHides;
  open: boolean;
  onPress: () => void;
}) {
  const [show, hide] =
    hides === "text"
      ? [SPEECH_TEXT.showText, SPEECH_TEXT.hideText]
      : [SPEECH_TEXT.showMeaning, SPEECH_TEXT.hideMeaning];
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      dataSet={markdownCopyDataSet.ignore}
      hitSlop={4}
      onPress={onPress}
      style={revealStyle}
      testID="gloss-reveal"
    >
      <Text style={styles.reveal}>{open ? hide : show}</Text>
    </PressHighlight>
  );
}

const HIDDEN_MEANING = "···";
const PLAYING_WORD = { ...speechDataSet.control, ...speechDataSet.playing } as const;

function WordCell({
  word,
  index,
  sentence,
  hides,
  language,
  showMeaning,
}: {
  word: GlossWord;
  index: number;
  sentence: string;
  hides: GlossHides;
  language: string;
  showMeaning: boolean;
}) {
  const spoken = spokenWord(word.word);
  const readText = useCallback(() => spoken, [spoken]);
  const speed = useSpokenSpeed(readText, language);
  const speak = useSpeak(language);
  const marked = useIsAsked(readText, sentence);
  const toggleMark = useToggleWordQuestion();
  const mark = useCallback(() => toggleMark(spoken, sentence), [toggleMark, spoken, sentence]);
  // In a quiz, pressing a word gives away that word alone.
  const [asked, setAsked] = useOpenedPart({ hides, sentence: spokenText(sentence), word: index });
  const meaningShown = showMeaning || asked;
  const givesAway = !meaningShown && word.meaning !== "";
  const press = useCallback(
    (event: GestureResponderEvent) => {
      const { shiftKey, metaKey, ctrlKey } = event.nativeEvent as Partial<
        Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">
      >;
      // React Native Web drops a click with Alt held.
      if (metaKey || ctrlKey) {
        mark();
        return;
      }
      if (givesAway) setAsked(true);
      speak(spoken, speed ?? (shiftKey ? "natural" : "slow"));
    },
    [givesAway, mark, setAsked, speak, spoken, speed],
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
  const meaning = word.meaning && !meaningShown ? HIDDEN_MEANING : word.meaning;
  const label = [word.word, meaningShown ? word.meaning : "", marked ? SPEECH_TEXT.marked : ""]
    .filter(Boolean)
    .join(", ");
  return (
    <PressHighlight
      highlightStyle={styles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={marked ? SPEECH_TEXT.unmarkHint : SPEECH_TEXT.markHint}
      disabled={!spoken}
      onPress={press}
      onLongPress={mark}
      style={style}
      dataSet={speed ? PLAYING_WORD : speechDataSet.control}
      testID="gloss-word"
    >
      <Text style={styles.wordText}>{word.word || " "}</Text>
      <Text style={styles.wordIpa}>{unbrokenIpa(word.ipa) || " "}</Text>
      <Text style={styles.wordMeaning}>{meaning || " "}</Text>
      {marked ? (
        <View style={styles.mark} testID="gloss-word-mark">
          <Text style={styles.markText}>?</Text>
        </View>
      ) : null}
    </PressHighlight>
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
  reveal: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  sentence: {
    flex: 1,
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
  translationRow: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing[2] },
  translation: {
    flex: 1,
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.content,
    lineHeight: Math.round(theme.fontSize.content * 1.4),
  },
  words: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  word: {
    maxWidth: "100%",
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface0,
  },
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
