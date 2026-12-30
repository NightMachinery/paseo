// YPaseo fork: see YPASEO.md. Renders a gloss block (gloss.ts): the sentence with its play buttons,
// its IPA, its translation, then the words, which wrap onto new rows. Pressing a word speaks it, and
// holding it marks it to be asked about (word-question.ts).
import { memo, useCallback, useMemo } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import { isNative } from "@/constants/platform";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import {
  parseGloss,
  parseGlossFence,
  type Gloss,
  type GlossMode,
  type GlossFence,
} from "@getpaseo/protocol/ypaseo/gloss/gloss";
import {
  GrammarToggle,
  PARAGRAPH,
  PLAYING_LINE,
  PlayButton,
  RevealButton,
  SentenceIpa,
  speakerStyles,
  styles,
  Translation,
  WordCell,
} from "./card-parts";
import { useCheckedIpa } from "./checked-ipa";
import { CutWord } from "./cut-word";
import { cardPressGuard } from "./card-press";
import { mainAction, nextPiece, nextWord, uncover } from "./card-state";
import { hearableOf } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import { isExercise } from "@getpaseo/protocol/ypaseo/gloss/exercise";
import { ExerciseCard } from "./exercise-card";
import { useOpenedCard } from "./opened-cards";
import { spokenText, spokenWord } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import { WordSegments } from "./word-segments";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";

function useCardControls(gloss: Gloss, language: string, mode: GlossMode) {
  const { card: opened, setCard, key } = useOpenedCard(mode, gloss.sentence);
  // Only a listening card covers its text.
  const card = useMemo(
    () => (mode === "hidden" ? opened : { ...opened, text: true }),
    [mode, opened],
  );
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
    (
      control: number | "main" | "text",
      event: GestureResponderEvent,
      shift = false,
      piece?: number | "whole",
    ) => {
      const main = action === "next" ? nextWord(card, gloss) : action;
      const step = control === "main" ? main : control;
      if (step === null) return;
      const updated = mode === "open" ? card : uncover(card, gloss, step, piece);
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

const NONE: readonly number[] = [];

/** Selecting text with the mouse ends in a click too. */
const isSelecting = () => !isNative && window.getSelection()?.isCollapsed === false;

export const GlossCard = memo(function GlossCard(card: { code: string } & GlossFence) {
  const { mode } = card;
  return isExercise(mode) ? <ExerciseCard {...card} mode={mode} /> : <WordCard {...card} />;
});

function WordCard({ code, language, mode }: { code: string } & GlossFence) {
  const written = useMemo(() => parseGloss(code, language, mode), [code, language, mode]);
  const { gloss, isIpaComing } = useCheckedIpa(written, language);
  const spoken = spokenText(gloss.sentence);
  const { card, allow, action, press, onMain, onText, onTranslation, wordId } = useCardControls(
    gloss,
    language,
    mode,
  );
  usePreparedSpeech(useCallback(() => [hearableOf(written, language)], [written, language]));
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
        const covered = nextPiece(card, gloss, index) !== -1;
        const label = SPEECH_TEXT.covered(index, gloss.words.length);
        if (word.pieceMeanings) {
          return (
            <CutWord
              // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
              key={index}
              word={word}
              meanings={word.pieceMeanings}
              seen={seen}
              showText={card.text}
              showMeanings={mode === "open"}
              coveredLabel={label}
              sentence={gloss.sentence}
              language={language}
              wordId={wordId(index)}
              index={index}
              onPress={press}
              allow={allow}
            />
          );
        }
        return (
          <WordCell
            // eslint-disable-next-line react/no-array-index-key -- a word can occur twice
            key={index}
            word={word}
            covered={covered ? label : null}
            sentence={gloss.sentence}
            language={language}
            showMeaning={mode === "open" || Boolean(seen?.meaning) || !spokenWord(word.word)}
            wordId={wordId(index)}
            index={index}
            onPress={press}
            allow={allow}
          >
            {word.pieces.length > 1 ? (
              <WordSegments
                word={word}
                covered={covered ? label : null}
                opened={seen?.pieces ?? NONE}
                language={language}
                wordId={wordId(index)}
                index={index}
                onPress={press}
              />
            ) : null}
          </WordCell>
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
}

/** A gloss block outside the native text view, which cannot draw one itself. */
export function GlossSegment({ code, language }: { code: string; language?: string }) {
  const fence = useMemo(() => parseGlossFence(language), [language]);
  return fence ? <GlossCard code={code} {...fence} /> : null;
}
