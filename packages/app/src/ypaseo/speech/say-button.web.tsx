// YPaseo fork: see YPASEO.md. A `say:` link on web: its label, then a speaker button. Holding the
// button marks the text to be asked about (word-question.ts).
import {
  useCallback,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import CircleHelp from "lucide-react-native/icons/circle-question-mark";
import Square from "lucide-react-native/icons/square";
import Volume2 from "lucide-react-native/icons/volume-2";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { spokenText } from "@getpaseo/protocol/ypaseo/gloss/spoken-text";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";
import { useIsAsked, useToggleWordQuestion } from "./word-question";

import { useWordHold } from "./word-hold.web";

export function SayLink({ language, children }: { language: string; children: ReactNode }) {
  const label = useRef<HTMLSpanElement>(null);
  const readText = useCallback(() => spokenText(label.current?.textContent ?? ""), []);
  const speed = useSpokenSpeed(readText, language);
  const speak = useSpeak(language);
  usePreparedSpeech(useCallback(() => [{ text: readText(), language }], [readText, language]));
  const marked = useIsAsked(readText, null);
  const toggleMark = useToggleWordQuestion();
  const mark = useCallback(() => toggleMark(readText(), null), [toggleMark, readText]);
  const { consume, ...hold } = useWordHold(mark);
  const press = useCallback(
    (event: MouseEvent) => {
      if (consume()) return;
      if (event.metaKey || event.ctrlKey) mark();
      // Pressing while it plays stops it, whichever speed it plays at.
      else speak(readText(), speed ?? (event.shiftKey ? "natural" : "slow"));
    },
    [consume, mark, speak, readText, speed],
  );
  const pressRight = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      // On a touch screen this comes from holding, which marks.
      if ((event.nativeEvent as { pointerType?: string }).pointerType === "touch") return;
      speak(readText(), "natural");
    },
    [speak, readText],
  );
  return (
    <span
      data-ypaseo-speech={speechDataSet.line.ypaseoSpeech}
      data-ypaseo-playing={speed ? speechDataSet.playing.ypaseoPlaying : undefined}
    >
      <span ref={label} lang={language}>
        {children}
      </span>
      <span
        style={UNBROKEN}
        data-paseo-markdown-ignore={markdownCopyDataSet.ignore.paseoMarkdownIgnore}
      >
        {WORD_JOINER}
        <SpeakerButton
          playing={speed !== null}
          marked={marked}
          onClick={press}
          onContextMenu={pressRight}
          {...hold}
        />
      </span>
    </span>
  );
}

type PressHandlers =
  | "onClick"
  | "onContextMenu"
  | "onPointerDown"
  | "onPointerMove"
  | "onPointerUp"
  | "onPointerCancel";

interface SpeakerButtonProps extends Pick<ComponentProps<"button">, PressHandlers> {
  playing: boolean;
  marked: boolean;
}

function SpeakerButton({ playing, marked, ...handlers }: SpeakerButtonProps) {
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const IdleIcon = marked ? CircleHelp : Volume2;
  const Icon = playing ? Square : IdleIcon;
  const color = playing || hovered || marked ? COLORS.active : COLORS.idle;
  const action = playing ? SPEECH_TEXT.stop : SPEECH_TEXT.slow;
  return (
    <button
      type="button"
      data-testid="say-link-button"
      data-ypaseo-hint={speechDataSet.control.ypaseoHint}
      title={playing ? SPEECH_TEXT.stop : SPEECH_TEXT.inlineHint}
      aria-label={marked ? `${action}, ${SPEECH_TEXT.marked}` : action}
      aria-pressed={playing}
      onMouseDown={keepFocus}
      {...handlers}
      onMouseEnter={enter}
      onMouseLeave={leave}
      style={hovered ? HOVERED_STYLE : BUTTON_STYLE}
    >
      <Icon size={ICON_SIZE} color={color} fill={playing ? color : "none"} />
    </button>
  );
}

// The reader may be in the middle of a message; hearing a sentence should not take the caret.
function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

// Together these keep the button on the line of the label's last word.
const WORD_JOINER = "\u2060";
const UNBROKEN = { whiteSpace: "nowrap" } as const;
const ICON_SIZE = 15;
// Unistyles' variables: its wrapper is a block, which a paragraph cannot hold.
const COLORS = {
  idle: "var(--colors-foreground-muted)",
  active: "var(--colors-accent-bright)",
  hover: "var(--colors-surface2)",
} as const;
// The padding makes the target larger; the negative margin keeps the line height.
const BUTTON_STYLE = {
  display: "inline-flex",
  alignItems: "center",
  verticalAlign: "middle",
  padding: 5,
  margin: "-5px -4px -3px 0",
  border: "none",
  borderRadius: 6,
  background: "none",
  cursor: "pointer",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
} as const;
const HOVERED_STYLE = { ...BUTTON_STYLE, background: COLORS.hover };
