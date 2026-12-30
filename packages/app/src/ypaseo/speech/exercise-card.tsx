// YPaseo fork: see YPASEO.md. The reader writes the sentence (exercise.ts). The card gives no
// verdict, since a sentence has many good answers: the agent corrects it in its reply. Help opens
// in steps, and the next message says how far it went.
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type NativeSyntheticEvent,
  type PressableStateCallbackType,
  type TextInputKeyPressEventData,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { isNative } from "@/constants/platform";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { MarkdownStreamingContext } from "@/components/markdown/streaming-context";
import { PressHighlight } from "@/components/ui/press-highlight";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import type { Theme } from "@/styles/theme";
import {
  PARAGRAPH,
  PLAYING_LINE,
  PlayButton,
  RevealButton,
  SentenceIpa,
  speakerStyles,
  styles as cardStyles,
  Translation,
  WordCell,
} from "./card-parts";
import { cardPressGuard } from "./card-press";
import type { CardState } from "./card-state";
import { useCheckedIpa } from "./checked-ipa";
import {
  parseExercises,
  shuffledWords,
  toggleWord,
  usedWords,
  type Exercise,
  type ExerciseMode,
} from "@getpaseo/protocol/ypaseo/gloss/exercise";
import { useChatHears } from "./chat-hears";
import { useAnswerInChat, useExerciseAnswer } from "./exercise-answer";
import { focusNextBox, useFittingBox } from "./exercise-focus";
import { useExerciseRoom } from "./exercise-room-view";
import type { Gloss, GlossFence } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { useOpenedCard } from "./opened-cards";
import { SayIt } from "./say-it";
import { hearableOf } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import { spokenText, spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";

const EMPTY: readonly string[] = [];

export function ExerciseCard({
  code,
  language,
  mode,
}: { code: string } & Omit<GlossFence, "mode"> & { mode: ExerciseMode }) {
  const exercises = useMemo(() => parseExercises(code, language, mode), [code, language, mode]);
  const speaker = exercises[0]?.gloss.speaker;
  const cardStyle = useMemo(
    () => [cardStyles.card, styles.exercises, speaker && speakerStyles(speaker).card],
    [speaker],
  );
  return (
    <View style={cardStyle} testID="exercise-card">
      {exercises.map((exercise, index) => {
        const { speaker: name } = exercise.gloss;
        const named = name && name !== exercises[index - 1]?.gloss.speaker;
        return (
          // eslint-disable-next-line react/no-array-index-key -- the same sentence can come twice
          <View key={index} style={styles.exercise}>
            {named ? <Speaker name={name} /> : null}
            <ExerciseItem exercise={exercise} language={language} mode={mode} />
          </View>
        );
      })}
    </View>
  );
}

function Speaker({ name }: { name: string }) {
  const style = useMemo(() => [cardStyles.speaker, speakerStyles(name).name], [name]);
  return (
    <Text selectable style={style} testID="gloss-speaker">
      {`${name}: `}
    </Text>
  );
}

interface Item {
  exercise: Exercise;
  language: string;
  mode: ExerciseMode;
}

/** What the reader wrote and sent, and the parts of the card they opened. */
function useExerciseItem({ exercise, language, mode }: Item) {
  const { prompt } = exercise;
  const { gloss, isIpaComing } = useCheckedIpa(exercise.gloss, language);
  const { card, setCard, key } = useOpenedCard(mode, gloss.sentence || prompt);
  const allow = useMemo(() => cardPressGuard(), []);
  const streaming = useContext(MarkdownStreamingContext);
  const draft = useExerciseAnswer(key, exercise);
  const elsewhere = useAnswerInChat(prompt);
  const known = useMemo(
    () => card.sent ?? (elsewhere === null ? null : [elsewhere]),
    [card.sent, elsewhere],
  );
  // Written again after it was sent: the draft wins.
  const sent = draft?.answers ? null : known;
  const boxes: Boxes = {
    answers: draft?.answers ?? EMPTY,
    sent,
    editable: draft !== null && !streaming,
    language,
    write: draft?.write ?? nothing,
  };
  const onWriteAgain = useCallback(() => {
    sent?.forEach((answer, index) => draft?.write(index, answer));
  }, [draft, sent]);
  const said = draft?.recording ?? (sent && card.said) ?? null;
  const saying = {
    card: key,
    prompt,
    language,
    editable: boxes.editable,
    said,
    say: draft?.say ?? nothing,
  };
  return { card, setCard, key, gloss, isIpaComing, allow, boxes, onWriteAgain, saying };
}

/** Whether the whole sentence is being spoken. */
function usePlaysSentence({ gloss }: Exercise, language: string): boolean {
  usePreparedSpeech(useCallback(() => [hearableOf(gloss, language)], [gloss, language]));
  const spoken = spokenText(gloss.sentence);
  const readText = useCallback(() => spoken, [spoken]);
  return useSpokenSpeed(readText, language) !== null;
}

function ExerciseItem(item: Item) {
  if (item.mode === "speak") return <SpokenItem {...item} />;
  return <WrittenItem {...item} />;
}

/** The sentence to read aloud. How it sounds comes with a press, or after it was sent. */
function SpokenItem(item: Item) {
  const { exercise, language, mode } = item;
  const { card, setCard, key, gloss, isIpaComing, allow, boxes, saying } = useExerciseItem(item);
  const { sent } = boxes;
  const hears = useChatHears();
  const spoken = spokenText(gloss.sentence);
  const playing = usePlaysSentence(exercise, language);
  const { said } = saying;
  return (
    <View
      style={styles.exercise}
      dataSet={playing ? PLAYING_LINE : speechDataSet.line}
      testID="exercise"
    >
      {sent ? <Text style={styles.label}>{SPEECH_TEXT.target}</Text> : null}
      {card.text || sent ? (
        <Answer
          sentence={gloss.sentence}
          spoken={spoken}
          ipa={gloss.ipa}
          isIpaComing={isIpaComing}
          language={language}
          allow={allow}
          onPress={undefined}
        />
      ) : (
        <Text selectable style={cardStyles.sentence} dataSet={PARAGRAPH} testID="exercise-prompt">
          {gloss.sentence}
        </Text>
      )}
      <BlankTranslation text={gloss.translation} {...{ card, setCard, allow, sent }} />
      {sent && !said ? <SentText text={sent[0]} /> : null}
      <SayIt {...saying} hears={hears} />
      {hears === false && !said && !sent ? (
        <Text style={styles.label} testID="say-it-unheard">
          {SPEECH_TEXT.cannotHear}
        </Text>
      ) : null}
      {sent ? null : (
        <Help
          exercise={exercise}
          {...{ gloss, language, mode, card, setCard, allow, cardKey: key }}
        >
          {null}
        </Help>
      )}
    </View>
  );
}

function WrittenItem(item: Item) {
  const { exercise, language, mode } = item;
  const { card, setCard, key, gloss, isIpaComing, allow, boxes, onWriteAgain, saying } =
    useExerciseItem(item);
  const hears = useChatHears();
  const { sent } = boxes;
  const view = useRef<View>(null);
  const room = useExerciseRoom();
  const spoken = spokenText(gloss.sentence);
  const playing = usePlaysSentence(exercise, language);
  const onAnswer = useCallback(
    (event: GestureResponderEvent) => {
      if (allow("main", event.nativeEvent, true)) setCard({ ...card, text: !card.text });
    },
    [allow, card, setCard],
  );
  const answer = card.text ? (
    <Answer
      sentence={gloss.sentence}
      spoken={spoken}
      ipa={gloss.ipa}
      isIpaComing={isIpaComing}
      language={language}
      allow={allow}
      onPress={sent ? onAnswer : undefined}
    />
  ) : null;
  return (
    <View
      ref={view}
      collapsable={false}
      onLayout={room.resized}
      style={styles.exercise}
      dataSet={playing ? PLAYING_LINE : speechDataSet.line}
      testID="exercise"
    >
      {mode === "blank" ? (
        <>
          <SentenceWithBoxes exercise={exercise} view={view} {...boxes} />
          <BlankTranslation text={gloss.translation} {...{ card, setCard, allow, sent }} />
        </>
      ) : (
        <>
          <Text selectable style={cardStyles.sentence} dataSet={PARAGRAPH} testID="exercise-prompt">
            {exercise.prompt}
          </Text>
          {sent && !sent[0]?.trim() && saying.said ? null : (
            <Box index={0} grows view={view} {...boxes} />
          )}
        </>
      )}
      {mode === "order" && !sent ? <Chips exercise={exercise} {...boxes} /> : null}
      {mode === "blank" ? null : <SayIt {...saying} hears={hears} />}
      {sent ? (
        <>
          <Text style={styles.label}>{SPEECH_TEXT.goodAnswer}</Text>
          {answer ?? (
            <Translation
              text={gloss.sentence}
              mode="plain"
              label={SPEECH_TEXT.compare}
              opened={false}
              onPress={onAnswer}
            />
          )}
          {boxes.editable && sent.some((text) => text.trim()) ? (
            <View style={styles.row}>
              <RevealButton small label={SPEECH_TEXT.writeAgain} onPress={onWriteAgain} />
            </View>
          ) : null}
        </>
      ) : (
        <Help
          exercise={exercise}
          {...{ gloss, language, mode, card, setCard, allow, cardKey: key }}
        >
          {answer}
        </Help>
      )}
    </View>
  );
}

const nothing = () => {};

interface Opened {
  card: CardState;
  setCard: (card: CardState) => void;
  allow: ReturnType<typeof cardPressGuard>;
}

function BlankTranslation({
  text,
  card,
  setCard,
  allow,
  sent,
}: Opened & { text: string; sent: readonly string[] | null }) {
  const press = useCallback(
    (event: GestureResponderEvent) => {
      if (!allow("text", event.nativeEvent)) return;
      setCard({
        ...card,
        translation: !card.translation,
        everTranslation: card.everTranslation || !sent,
      });
    },
    [allow, card, sent, setCard],
  );
  return <Translation text={text} mode="plain" opened={card.translation} onPress={press} />;
}

/** The words of an order exercise lie there from the start, so its help is the sentence. */
function nextHelpOf(card: CardState, mode: ExerciseMode) {
  if (card.text) return "hide";
  if (mode === "speak") return "listen";
  return card.help || mode === "order" ? "answer" : "help";
}

/** First a box per word with its meaning, whose press shows and speaks the word; then all of it. */
function Help({
  exercise: { blanks },
  gloss: { sentence, words },
  language,
  mode,
  card,
  setCard,
  allow,
  cardKey,
  children,
}: Item & Opened & { gloss: Gloss; cardKey: string; children: ReactNode }) {
  const speak = useSpeak(language);
  const next = nextHelpOf(card, mode);
  const onHelp = useCallback(
    (event: GestureResponderEvent) => {
      if (!allow("main", event.nativeEvent, true)) return;
      if (next === "help") setCard({ ...card, help: true });
      else if (next === "answer") setCard({ ...card, text: true, everText: true });
      else if (next === "listen") {
        setCard({ ...card, text: true, everText: true });
        speak(spokenText(sentence), "slow", true);
      } else setCard({ ...card, help: false, text: false, translation: false, words: {} });
    },
    [allow, card, next, sentence, setCard, speak],
  );
  const onWord = useCallback(
    (index: number, event: GestureResponderEvent, shift: boolean) => {
      if (!allow(index, event.nativeEvent)) return;
      const opens = !card.words[index]?.meaning;
      if (opens) {
        setCard({
          ...card,
          words: { ...card.words, [index]: { pieces: [], meaning: true } },
          everWords: { ...card.everWords, [index]: "meaning" },
        });
      }
      const word = spokenWord(words[index]!.word);
      speak(word, shift ? "natural" : "slow", opens, `${cardKey}:${index}`);
    },
    [allow, card, cardKey, setCard, speak, words],
  );
  if (!sentence) return null;
  const isBlank = mode === "blank";
  return (
    <>
      {card.help || card.text ? (
        <View style={cardStyles.words} dataSet={markdownCopyDataSet.ignore}>
          {words.map((word, index) => {
            const covers = !isBlank || blanks.some((blank) => blank.word === index);
            const opened = card.text || Boolean(card.words[index]?.meaning);
            return (
              <WordCell
                // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
                key={index}
                word={word}
                covered={covers && !opened ? SPEECH_TEXT.covered(index, words.length) : null}
                coveredMeaning={isBlank ? "" : word.meaning}
                sentence={sentence}
                language={language}
                showMeaning={!isBlank || opened || !spokenWord(word.word)}
                wordId={`${cardKey}:${index}`}
                index={index}
                onPress={onWord}
                allow={allow}
              />
            );
          })}
        </View>
      ) : null}
      {children}
      <View style={styles.row}>
        <RevealButton
          quiet
          label={SPEECH_TEXT[next]}
          testID={mode === "speak" ? "exercise-hear" : undefined}
          onPress={onHelp}
        />
      </View>
    </>
  );
}

/** The text to find, as one good answer. */
function Answer({
  sentence,
  spoken,
  ipa,
  isIpaComing,
  language,
  allow,
  onPress,
}: {
  sentence: string;
  spoken: string;
  ipa: string;
  isIpaComing: boolean;
  language: string;
  allow: ReturnType<typeof cardPressGuard>;
  onPress: ((event: GestureResponderEvent) => void) | undefined;
}) {
  const text = useMemo(() => [cardStyles.sentence, cardStyles.inline], []);
  return (
    <View testID="exercise-answer">
      <View style={cardStyles.header}>
        <View style={cardStyles.controls} dataSet={markdownCopyDataSet.ignore}>
          <PlayButton text={spoken} language={language} speed="slow" allow={allow} />
          <PlayButton text={spoken} language={language} speed="natural" allow={allow} />
        </View>
        <Text
          selectable
          onPress={onPress}
          accessibilityHint={onPress ? SPEECH_TEXT.coverHint : undefined}
          style={text}
          dataSet={PARAGRAPH}
        >
          {sentence}
        </Text>
      </View>
      <SentenceIpa ipa={ipa} isComing={isIpaComing} />
    </View>
  );
}

interface Boxes {
  answers: readonly string[];
  /** What was sent; the boxes are closed then. */
  sent: readonly string[] | null;
  editable: boolean;
  language: string;
  write: (index: number, text: string) => void;
}

function SentText({ text, blank = false }: { text: string | undefined; blank?: boolean }) {
  return (
    <View style={blank ? SENT_BLANK : SENT_BOX} testID="exercise-sent">
      <Text selectable style={styles.sentText}>
        {text?.trim() || "…"}
      </Text>
    </View>
  );
}

interface BoxView {
  /** The exercise around the box, which should stay in view with it. */
  view: RefObject<View | null>;
}

function Box({
  index,
  answers,
  sent,
  editable,
  language,
  write,
  view,
  grows = false,
}: Boxes & BoxView & { index: number; grows?: boolean }) {
  const ref = useRef<EditingTextInputHandle>(null);
  const room = useExerciseRoom();
  const onFocus = useCallback(() => room.enter({ exercise: view, box: ref }), [room, view]);
  const onBlur = useCallback(() => room.leave(ref), [room]);
  const text = answers[index] ?? "";
  const first = useRef(text).current;
  // The draft can change without the box: a message goes out, or a failed one comes back.
  useEffect(() => {
    if (ref.current && ref.current.getText() !== text) ref.current.replaceText(text);
  }, [text]);
  useFittingBox(ref, text, !grows);
  const onChangeText = useCallback(
    (next: string) => {
      write(index, next.replace(/\s*\n\s*/g, " "));
      room.typed();
    },
    [index, room, write],
  );
  const onKeyPress = useCallback((event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (isNative || event.nativeEvent.key !== "Enter") return;
    const { shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
    if (isComposing) return;
    event.preventDefault();
    focusNextBox(ref, shiftKey ? -1 : 1);
  }, []);
  const onSubmit = useCallback(() => void (isNative && focusNextBox(ref, 1)), []);
  if (sent) return <SentText text={sent[index]} blank={!grows} />;
  return (
    <ThemedInput
      ref={ref}
      initialValue={first}
      onChangeText={onChangeText}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyPress={onKeyPress}
      onSubmitEditing={onSubmit}
      submitBehavior="submit"
      multiline
      // On Android it would also be the most the box ever shows.
      numberOfLines={isNative ? undefined : 1}
      scrollEnabled={false}
      editable={editable}
      placeholder={grows ? SPEECH_TEXT.write(language) : undefined}
      accessibilityLabel={SPEECH_TEXT.write(language)}
      // Nothing may write the sentence for the reader.
      autoCorrect={false}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize={grows ? "sentences" : "none"}
      returnKeyType="next"
      enterKeyHint="next"
      style={grows ? styles.box : styles.blank}
      dataSet={markdownCopyDataSet.ignore}
      testID="exercise-box"
      {...{ lang: language }}
    />
  );
}

/** The words of the sentence with the boxes between them, wrapping like text. */
function SentenceWithBoxes({ exercise, view, ...boxes }: Boxes & BoxView & { exercise: Exercise }) {
  const { gloss, blanks } = exercise;
  return (
    <View style={styles.flow} testID="exercise-prompt">
      {gloss.words.map((word, index) => {
        const box = blanks.findIndex((blank) => blank.word === index);
        const blank = blanks[box];
        const key = `${index}:${word.word}`;
        if (!blank) return <Piece key={key} text={word.word} />;
        return (
          <View key={key} style={styles.flowWord}>
            <Piece text={blank.before} />
            <Box index={box} view={view} {...boxes} />
            <Piece text={blank.after} />
          </View>
        );
      })}
    </View>
  );
}

function Piece({ text }: { text: string }): ReactNode {
  if (!text) return null;
  return <Text style={cardStyles.sentence}>{text}</Text>;
}

/** The words to pick from. A press writes one at the end, or takes it out again. */
function Chips({ exercise, answers, editable, write }: Boxes & { exercise: Exercise }) {
  const words = useMemo(() => shuffledWords(exercise.gloss), [exercise.gloss]);
  const answer = answers[0] ?? "";
  const used = useMemo(() => usedWords(answer, words), [answer, words]);
  const press = useCallback(
    (index: number) => write(0, toggleWord(answer, words, index)),
    [answer, words, write],
  );
  return (
    <View style={cardStyles.words} dataSet={markdownCopyDataSet.ignore}>
      {words.map((word, index) => (
        <Chip
          // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
          key={index}
          index={index}
          word={word}
          used={used[index] !== null}
          disabled={!editable}
          onPress={press}
        />
      ))}
    </View>
  );
}

function Chip({
  index,
  word,
  used,
  disabled,
  onPress,
}: {
  index: number;
  word: string;
  used: boolean;
  disabled: boolean;
  onPress: (index: number) => void;
}) {
  const press = useCallback(() => onPress(index), [index, onPress]);
  const style = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      cardStyles.word,
      styles.chip,
      hovered && cardStyles.highlighted,
      used && styles.used,
    ],
    [used],
  );
  return (
    <PressHighlight
      highlightStyle={cardStyles.highlighted}
      accessibilityRole="button"
      accessibilityLabel={used ? SPEECH_TEXT.takeOut(word) : word}
      disabled={disabled}
      onPress={press}
      style={style}
      dataSet={speechDataSet.control}
      testID="exercise-chip"
    >
      <Text style={cardStyles.wordText}>{word}</Text>
    </PressHighlight>
  );
}

const ThemedInput = withUnistyles(EditingTextInput, (theme: Theme) => ({
  placeholderTextColor: theme.colors.foregroundExtraMuted,
  selectionColor: theme.colors.accentBright,
}));

const styles = StyleSheet.create((theme) => {
  const text = {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.content,
    lineHeight: Math.round(theme.fontSize.content * 1.4),
  } as const;
  const box = {
    ...text,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface0,
    paddingHorizontal: theme.spacing[2],
  } as const;
  return {
    exercises: { gap: theme.spacing[4] },
    exercise: { gap: theme.spacing[2] },
    box: {
      ...box,
      minHeight: 40,
      paddingVertical: theme.spacing[2],
      textAlignVertical: "top",
    },
    // As wide as its text.
    blank: {
      ...box,
      minWidth: 96,
      maxWidth: "100%",
      minHeight: 32,
      paddingVertical: 4,
      textAlignVertical: "top",
    },
    closed: { backgroundColor: theme.colors.surface2, borderColor: "transparent" },
    sentText: text,
    row: { flexDirection: "row" },
    label: {
      color: theme.colors.foregroundMuted,
      fontFamily: theme.fontFamily.ui,
      fontSize: theme.fontSize.sm,
      marginBottom: -theme.spacing[1],
    },
    flow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.spacing[1] },
    flowWord: { flexDirection: "row", alignItems: "center", gap: 2 },
    chip: { flexGrow: 0, minHeight: 36, justifyContent: "center" },
    used: { opacity: 0.4 },
  };
});

const SENT_BOX = [styles.box, styles.closed];
const SENT_BLANK = [styles.blank, styles.closed];
