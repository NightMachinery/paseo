// YPaseo fork: see YPASEO.md. A `say:` link on web: its label, then a speaker button.
import {
  useCallback,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Square, Volume2 } from "lucide-react-native";
import { markdownCopyDataSet } from "@/assistant-selection-copy/markup";
import { spokenText } from "./say-link";
import {
  SPEECH_TEXT,
  speechDataSet,
  usePreparedSpeech,
  useSpeak,
  useSpokenSpeed,
} from "./use-speech";

export function SayLink({ language, children }: { language: string; children: ReactNode }) {
  const label = useRef<HTMLSpanElement>(null);
  const readText = useCallback(() => spokenText(label.current?.textContent ?? ""), []);
  const speed = useSpokenSpeed(readText, language);
  const speak = useSpeak(language);
  usePreparedSpeech(useCallback(() => [{ text: readText(), language }], [readText, language]));
  const press = useCallback(
    (event: MouseEvent) => speak(readText(), event.shiftKey ? "natural" : "slow"),
    [speak, readText],
  );
  // Also what a long press sends on a touch screen.
  const pressNatural = useCallback(
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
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
          // Pressing while it plays stops it, whichever speed it plays at.
          onClick={speed === "natural" ? pressNatural : press}
          onContextMenu={pressNatural}
        />
      </span>
    </span>
  );
}

interface SpeakerButtonProps extends Pick<ComponentProps<"button">, "onClick" | "onContextMenu"> {
  playing: boolean;
}

function SpeakerButton({ playing, onClick, onContextMenu }: SpeakerButtonProps) {
  const [hovered, setHovered] = useState(false);
  const enter = useCallback(() => setHovered(true), []);
  const leave = useCallback(() => setHovered(false), []);
  const Icon = playing ? Square : Volume2;
  const color = playing || hovered ? COLORS.active : COLORS.idle;
  return (
    <button
      type="button"
      data-testid="say-link-button"
      data-ypaseo-hint={speechDataSet.control.ypaseoHint}
      title={playing ? SPEECH_TEXT.stop : SPEECH_TEXT.inlineHint}
      aria-label={playing ? SPEECH_TEXT.stop : SPEECH_TEXT.slow}
      aria-pressed={playing}
      onMouseDown={keepFocus}
      onClick={onClick}
      onContextMenu={onContextMenu}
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
