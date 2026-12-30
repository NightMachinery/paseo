// YPaseo fork: see YPASEO.md. Hearing the focused chat from the keyboard: its `say:` links and gloss
// cards (ypaseo/speech). A cursor marks one line, or one word of a card; moving it plays nothing.
// The commands press the controls the mouse would, so a hidden card keeps its text to itself. They
// act on the focused pane's chat from any region and from its composer, whose draft and caret stay.
import { speechPlayer } from "../../speech/player";
import { SPEECH_TEXT, speechDataSet } from "../../speech/use-speech";
import { EXERCISE_BOX } from "../../speech/exercise-focus.web";
import {
  isTextBox,
  isVisible,
  regionElement,
  selectBox,
  selectedTextBox,
} from "../engine/focus.web";
import { showEvilFeedback } from "../engine/store";
import { askAbout, startHintsIn } from "./hints.web";
import type { EvilCommandDefinition } from "./registry";

const LINE = `[data-ypaseo-speech="${speechDataSet.line.ypaseoSpeech}"]`;
const WORD = '[data-testid="gloss-word"]';
/**
 * Of a word cut into parts, what the next press opens: its spelling from the left, then what each part
 * means, then what the word does. With nothing left, a press on any part plays the word.
 */
const PARTS = [
  '[data-testid="gloss-piece"][data-ypaseo-covered]',
  '[data-testid="gloss-piece"][data-ypaseo-reveal]',
  '[data-testid="gloss-whole"]',
];
/** What can be asked about. */
const ASKABLE =
  '[data-testid="gloss-word"]:not([data-ypaseo-covered]), [data-testid="say-link-button"], [data-testid="gloss-grammar"]';
const CONTROLS =
  '[data-testid="say-link-button"], [data-testid^="gloss-"][role="button"], [data-testid="exercise-chip"], [data-testid="exercise-hear"], [data-testid^="say-it"][role="button"]';
/** A listening card's button, which stands first, else the translation itself. */
const REVEAL = '[data-testid="gloss-reveal"], [data-testid="gloss-translation"]';
const HEAR = '[data-testid="exercise-hear"]';
const SHOW_TEXT = `[data-testid="gloss-show-text"], ${HEAR}`;
/** Starts a recording, and stops it. */
const SAY = '[data-testid="say-it"]';
const SAID = '[data-testid="say-it-play"]';
const CHIP = '[data-testid="exercise-chip"]';
const GRAMMAR = '[data-testid="gloss-grammar"]';
const PLAYING = "[data-ypaseo-playing]";
const CURSOR = "data-ypaseo-speech-cursor";
/** Pages of the transcript to look through for the next line; only the rows near it are mounted. */
const MAX_PAGES = 12;

const TEXT = {
  noNewer: "No newer line to hear",
  noOlder: "No older line to hear",
  noWords: "This line has no words to pick",
  hidden: "Show the text first",
  nothingToAsk: "Nothing to ask about here. A covered word has to be uncovered first",
  nothingHidden: "This line hides nothing",
  lastWord: "Last word",
  firstWord: "First word",
  noCard: "No card on screen",
  notACard: "This line is not a card",
  noBox: "No empty box on screen",
  nothingToSay: "No exercise to say on screen",
} as const;

interface Cursor {
  line: HTMLElement;
  word: HTMLElement | null;
  /** The word's place in its line. */
  place: number;
  newestRow: string | null;
}
let cursor: Cursor | null = null;

function chatBox(): HTMLElement | null {
  const chats = regionElement("main")?.querySelectorAll<HTMLElement>(
    '[data-testid="agent-chat-scroll"]',
  );
  return [...(chats ?? [])].find(isVisible) ?? null;
}

const top = (element: HTMLElement) => element.getBoundingClientRect().top;

/** The mounted lines, as read: down the page, then along the row. */
function linesIn(box: HTMLElement): HTMLElement[] {
  const lines = [...box.querySelectorAll<HTMLElement>(LINE)].filter(isVisible);
  const rects = new Map(lines.map((line) => [line, line.getBoundingClientRect()]));
  return lines.sort((a, b) => {
    const [x, y] = [rects.get(a)!, rects.get(b)!];
    return Math.abs(x.top - y.top) > 4 ? x.top - y.top : x.left - y.left;
  });
}

function onScreen(element: HTMLElement, box: HTMLElement): boolean {
  const [line, view] = [element.getBoundingClientRect(), box.getBoundingClientRect()];
  return line.bottom > view.top && line.top < view.bottom;
}

const rowOf = (line: HTMLElement | undefined) =>
  line?.closest<HTMLElement>("[data-message-id]")?.dataset.messageId ?? null;

function clearMarks(): void {
  document.querySelectorAll(`[${CURSOR}]`).forEach((marked) => marked.removeAttribute(CURSOR));
}

const wordsIn = (line: HTMLElement) => [...line.querySelectorAll<HTMLElement>(`${WORD}, ${CHIP}`)];

/** The marked word. The page replaces the box of a cut word once its last part is open. */
function cursorWord(): HTMLElement | null {
  if (!cursor?.word || cursor.word.isConnected) return cursor?.word ?? null;
  const word = cursor.line.isConnected ? wordsIn(cursor.line)[cursor.place] : undefined;
  cursor.word = word?.matches(WORD) ? word : null;
  cursor.word?.setAttribute(CURSOR, "");
  return cursor.word;
}

function setCursor(box: HTMLElement, line: HTMLElement, word: HTMLElement | null): void {
  clearMarks();
  const place = word ? wordsIn(line).indexOf(word) : -1;
  cursor = { line, word, place, newestRow: rowOf(linesIn(box).at(-1)) };
  // The box Escape left would take the next `i` back to it.
  const left = selectedTextBox();
  if (left?.matches(EXERCISE_BOX) && !line.contains(left)) selectBox(null);
  const marked = word ?? line;
  marked.setAttribute(CURSOR, "");
  marked.scrollIntoView({ block: "nearest" });
}

/** A step of the Escape ladder: stops the voice, then drops the cursor. */
export function escapeSpeech(): boolean {
  if (speechPlayer.stop()) return true;
  if (!cursor) return false;
  cursor = null;
  clearMarks();
  return true;
}

/** The exercise the reader is writing, or has just left with Escape. */
function writtenLine(box: HTMLElement): HTMLElement | null {
  const active = document.activeElement;
  const text = isTextBox(active) ? active : selectedTextBox();
  const line = text?.matches(EXERCISE_BOX) ? text.closest<HTMLElement>(LINE) : null;
  return line && box.contains(line) ? line : null;
}

/** The marked line, unless it scrolled away or a newer message brought lines of its own. */
function cursorLine(box: HTMLElement): HTMLElement | null {
  const written = writtenLine(box);
  if (written && written !== cursor?.line) setCursor(box, written, null);
  if (!cursor) return null;
  const { line, newestRow } = cursor;
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const replaced = atEnd && rowOf(linesIn(box).at(-1)) !== newestRow;
  if (line.isConnected && box.contains(line) && onScreen(line, box) && !replaced) return line;
  cursor = null;
  clearMarks();
  return null;
}

/** The marked line, else the lowest one on screen: at the end of the chat, the newest. */
function currentLine(box: HTMLElement): HTMLElement | null {
  const marked = cursorLine(box);
  if (marked) return marked;
  const bottom = box.getBoundingClientRect().bottom;
  return linesIn(box).findLast((line) => top(line) < bottom) ?? null;
}

function press(element: HTMLElement, keys: { shiftKey?: boolean } = {}): void {
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...keys }));
  void frames(1).then(cursorWord);
}

const linkButton = (line: HTMLElement) =>
  line.querySelector<HTMLElement>('[data-testid="say-link-button"]');

function play(natural: boolean): boolean {
  const box = chatBox();
  const line = box && currentLine(box);
  if (!line) return false;
  const word = cursorWord();
  if (!word?.dataset.ypaseoReveal && (word ?? line).matches(PLAYING)) {
    speechPlayer.stop();
    return true;
  }
  if (word) {
    const part = PARTS.map((selector) => word.querySelector<HTMLElement>(selector)).find(Boolean);
    press(part ?? word, { shiftKey: natural });
    return true;
  }
  const card = line.querySelector<HTMLElement>(
    `[data-testid="gloss-play-${natural ? "natural" : "slow"}"]`,
  );
  if (card) press(card);
  else
    press(linkButton(line) ?? line.querySelector<HTMLElement>(HEAR) ?? line, { shiftKey: natural });
  return true;
}

/** Marks the grammar of a card's sentence for the next message, or takes the mark back. */
function askGrammar(line: HTMLElement): void {
  const button = line.querySelector<HTMLElement>(GRAMMAR);
  if (!button) showEvilFeedback(TEXT.notACard);
  else if (button.ariaDisabled === "true") showEvilFeedback(TEXT.hidden);
  else press(button);
}

/** The marked line, else the newest card on screen. */
function grammar(): boolean {
  const box = chatBox();
  if (!box) return false;
  const bottom = box.getBoundingClientRect().bottom;
  const line =
    cursorLine(box) ??
    linesIn(box).findLast((card) => top(card) < bottom && card.querySelector(GRAMMAR));
  if (line) askGrammar(line);
  else showEvilFeedback(TEXT.noCard);
  return true;
}

/**
 * Marks the word or the `say:` link at the cursor for the next message, or unmarks it. Without one,
 * every word, link and sentence on screen that can be asked about gets letters to pick it by.
 */
function ask(): boolean {
  const box = chatBox();
  if (!box) return false;
  const line = cursorLine(box);
  const target = cursorWord() ?? (line && linkButton(line));
  if (target?.dataset.ypaseoCovered) showEvilFeedback(SPEECH_TEXT.uncoverFirst);
  else if (target) askAbout(target);
  else
    return startHintsIn(
      {
        root: box,
        overlay: null,
        preferred: line ?? box,
        skip: () => false,
        targets: ASKABLE,
        none: TEXT.nothingToAsk,
        name: "speech",
      },
      "mark",
    );
  return true;
}

function repeat(): boolean {
  const again = speechPlayer.repeat();
  if (!again) return false;
  again.then(
    (outcome) => outcome === "no-voice" && showEvilFeedback(SPEECH_TEXT.noVoiceAtAll),
    () => showEvilFeedback(SPEECH_TEXT.failed),
  );
  return true;
}

async function frames(count: number): Promise<void> {
  for (let left = count; left > 0; left--) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

/** The line `step` away, scrolling the virtualized transcript until it is mounted. */
async function findLine(box: HTMLElement, step: 1 | -1): Promise<HTMLElement | null> {
  const from = cursorLine(box);
  for (let page = 0; page < MAX_PAGES; page++) {
    const lines = linesIn(box);
    if (from) {
      const next = lines[lines.indexOf(from) + step];
      if (from.isConnected && lines.includes(from) && next) return next;
    } else {
      // Without a cursor, moving up starts at the lowest line on screen, and moving down at the
      // first one.
      const visible = lines.filter((line) => onScreen(line, box));
      const first = step < 0 ? visible.at(-1) : visible[0];
      if (first) return first;
    }
    const before = box.scrollTop;
    if (step < 0) box.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    box.scrollTop += step * box.clientHeight * 0.8;
    await frames(3);
    if (Math.abs(box.scrollTop - before) < 1) return null;
    if (from && !from.isConnected) {
      // The marked row unmounted behind: whatever is on screen now lies past it.
      const visible = linesIn(box).filter((line) => onScreen(line, box));
      const found = step < 0 ? visible.at(-1) : visible[0];
      if (found) return found;
    }
  }
  return null;
}

async function moveLine(step: 1 | -1, count: number): Promise<void> {
  const box = chatBox();
  if (!box) return;
  for (let i = 0; i < count; i++) {
    const back = box.scrollTop;
    const line = await findLine(box, step);
    if (!line) {
      box.scrollTop = back;
      showEvilFeedback(step < 0 ? TEXT.noOlder : TEXT.noNewer);
      return;
    }
    setCursor(box, line, null);
  }
}

function moveWord(step: 1 | -1, count: number): boolean {
  const box = chatBox();
  const line = box && currentLine(box);
  if (!line) return false;
  const words = wordsIn(line);
  if (words.length === 0) {
    showEvilFeedback(TEXT.noWords);
    return true;
  }
  const word = cursorWord();
  const at = word ? words.indexOf(word) : -1;
  const outside = step > 0 ? -1 : words.length;
  const target = (at >= 0 ? at : outside) + step * count;
  const index = Math.min(Math.max(target, 0), words.length - 1);
  if (index !== target) showEvilFeedback(step > 0 ? TEXT.lastWord : TEXT.firstWord);
  setCursor(box, line, words[index]!);
  return true;
}

function reveal(selector: string): boolean {
  const box = chatBox();
  const line = box && currentLine(box);
  if (!line) return false;
  const button = line.querySelector<HTMLElement>(selector);
  if (button) press(button);
  else showEvilFeedback(TEXT.nothingHidden);
  return true;
}

/** Into the box of the marked exercise, for `i`. */
export function enterMarkedBox(): boolean {
  const box = chatBox();
  const target = box && cursor && cursorLine(box)?.querySelector<HTMLElement>(EXERCISE_BOX);
  if (!target) return false;
  target.focus();
  return true;
}

/** Into the first empty box on screen, else the first one that is there. */
function write(): boolean {
  const box = chatBox();
  if (!box) return false;
  const boxes = [...box.querySelectorAll<HTMLTextAreaElement>(EXERCISE_BOX)];
  const visible = boxes.filter((area) => onScreen(area, box) && !area.disabled);
  const target = visible.find((area) => !area.value.trim()) ?? visible[0];
  if (target) target.focus();
  else showEvilFeedback(TEXT.noBox);
  return true;
}

/** Records the marked exercise, else the first one on screen not said yet. Again: stops. */
function say(): boolean {
  const box = chatBox();
  if (!box) return false;
  const running = box.querySelector<HTMLElement>(`${SAY}[data-ypaseo-recording]`);
  const buttons = [...box.querySelectorAll<HTMLElement>(SAY)].filter((one) => onScreen(one, box));
  const isSaid = (button: HTMLElement) => button.closest(LINE)?.querySelector(SAID) != null;
  const target =
    running ??
    cursorLine(box)?.querySelector<HTMLElement>(SAY) ??
    buttons.find((button) => !isSaid(button)) ??
    buttons[0];
  if (target) press(target);
  else showEvilFeedback(TEXT.nothingToSay);
  return true;
}

const hasLines = () => chatBox()?.querySelector(LINE) != null;

const NEEDS_LINE = { when: hasLines, need: "a chat with a line to hear" } as const;

export const SPEECH_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    ...NEEDS_LINE,
    id: "speech-toggle",
    label: "Play or stop the line, slowly",
    description:
      "Speaks the line or word at the speech cursor, or without one the newest line on screen. Again: stops.",
    aliases: ["say", "speak", "listen", "audio", "pronounce", "stop"],
    run: () => play(false),
  },
  {
    ...NEEDS_LINE,
    id: "speech-natural",
    label: "Play or stop the line at natural speed",
    aliases: ["say", "speak", "listen", "audio", "normal", "fast"],
    run: () => play(true),
  },
  {
    id: "speech-repeat",
    label: "Play the last thing heard again",
    description: "Speaks what was last played once more, from its start and at the same speed.",
    aliases: ["say", "speak", "listen", "again", "replay"],
    when: () => speechPlayer.canRepeat(),
    need: "something played before",
    run: repeat,
  },
  {
    // Lines further up may not be mounted yet, so this looks rather than refusing.
    id: "speech-line-next",
    label: "Next line to hear",
    aliases: ["say", "speak", "listen", "sentence"],
    when: () => chatBox() !== null,
    need: "an agent's chat",
    repeatable: true,
    run: (count) => {
      void moveLine(1, count);
      return true;
    },
  },
  {
    id: "speech-line-prev",
    label: "Previous line to hear",
    aliases: ["say", "speak", "listen", "sentence"],
    when: () => chatBox() !== null,
    need: "an agent's chat",
    repeatable: true,
    run: (count) => {
      void moveLine(-1, count);
      return true;
    },
  },
  {
    ...NEEDS_LINE,
    id: "speech-word-next",
    label: "Next word of the card",
    aliases: ["say", "speak", "listen", "gloss"],
    repeatable: true,
    run: (count) => moveWord(1, count),
  },
  {
    ...NEEDS_LINE,
    id: "speech-word-prev",
    label: "Previous word of the card",
    aliases: ["say", "speak", "listen", "gloss"],
    repeatable: true,
    run: (count) => moveWord(-1, count),
  },
  {
    ...NEEDS_LINE,
    id: "speech-reveal",
    label: "Show the next part, translate or hide the card",
    aliases: ["gloss", "quiz", "answer", "translation", "fold"],
    run: () => reveal(REVEAL),
  },
  {
    ...NEEDS_LINE,
    id: "speech-show-text",
    label: "Show the whole text of the listening card",
    aliases: ["gloss", "listen", "uncover"],
    run: () => reveal(SHOW_TEXT),
  },
  {
    ...NEEDS_LINE,
    id: "speech-ask",
    label: "Mark a word to ask about it",
    description:
      "Marks the word or play link at the speech cursor, to be asked about in your next message. Without one, letters appear on every word, link and Explain grammar button on screen; with Shift they stay for the next one. Again: takes the mark back.",
    aliases: ["question", "explain", "clarify", "gloss"],
    run: ask,
  },
  {
    ...NEEDS_LINE,
    id: "speech-grammar",
    label: "Ask for the grammar of the card's sentence",
    description:
      "Your next message asks to explain the grammar of the marked card, or of the newest one on screen. Again: takes it back.",
    aliases: ["question", "explain", "gloss", "sentence"],
    run: grammar,
  },
  {
    ...NEEDS_LINE,
    id: "speech-write",
    label: "Write the exercise",
    description:
      "Into the first empty box of the exercises on screen. RET goes on to the next box, and after the last one to the composer; S-RET goes back.",
    aliases: ["gloss", "answer", "fill", "translate"],
    typing: true,
    run: write,
  },
  {
    ...NEEDS_LINE,
    id: "speech-say",
    label: "Say the exercise aloud, or stop",
    description:
      "Records the marked exercise, or the first one on screen that is not said yet. Again: stops. Escape gives the recording up. It goes out with your next message.",
    aliases: ["record", "microphone", "voice", "pronounce", "read"],
    run: say,
  },
  {
    ...NEEDS_LINE,
    id: "speech-hints",
    label: "Play a line or a word by its hint",
    aliases: ["say", "speak", "listen", "avy", "gloss"],
    run: () => {
      const root = chatBox();
      if (!root) return false;
      const skip = (element: HTMLElement) => !element.matches(CONTROLS);
      return startHintsIn({ root, overlay: null, preferred: root, skip, name: "speech" }, "click");
    },
  },
];
