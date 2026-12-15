// YPaseo fork: see YPASEO.md. Scrolling the chat and other pages from Normal mode. The transcript
// is virtualized, so chat keys scroll it rather than move a row cursor; `J`/`K` (and `}`/`{` in a
// chat) reuse the fork's prompt navigation (ypaseo/prompt-navigation-keys.web.ts) by sending it
// its own key, which the focused pane's transcript answers from any region. A count on `gg` goes
// to that prompt of yours counted from the chat's start (`3gg`: the third), as Vim's count goes to
// that line; a count on `G` counts from your newest prompt instead (`1G`: the latest). Plain `gg` is `1gg` in a chat: the first prompt, loading history if
// needed, or the very top when the start is already there; elsewhere, and in a chat without a
// prompt of yours, it scrolls to the top. Plain `G` scrolls to the bottom.
import {
  type PromptGotoFrom,
  promptGotoFeedback,
  promptNavigationOutcome,
  requestPromptGoto,
} from "../../prompt-navigation";
import { isVisible, regionElement } from "../engine/focus.web";
import { showEvilFeedback, useEvilUiStore } from "../engine/store";
import type { EvilCommandDefinition } from "./registry";

const LINE_PX = 40;

function isScrollable(element: HTMLElement): boolean {
  if (element.scrollHeight <= element.clientHeight + 1 || !isVisible(element)) {
    return false;
  }
  const overflow = getComputedStyle(element).overflowY;
  return overflow === "auto" || overflow === "scroll";
}

/** What the region's scrolling keys move: the chat transcript, or the largest scrollable box. */
export function scrollTarget(): HTMLElement | null {
  const root = regionElement(useEvilUiStore.getState().region);
  if (!root) {
    return null;
  }
  const chats = root.querySelectorAll<HTMLElement>('[data-testid="agent-chat-scroll"]');
  const chat = [...chats].find(isVisible);
  if (chat) {
    return chat;
  }
  const boxes = [...root.querySelectorAll<HTMLElement>("*")].filter(isScrollable);
  boxes.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth);
  return boxes[0] ?? null;
}

type ScrollAmount = (box: HTMLElement) => number;

/**
 * Tell the box that the scroll up about to happen is the reader's. A chat transcript following
 * its end only lets go when a wheel, arrow key, scrollbar drag or touch came just before the
 * scroll; a script's scroll it takes for a layout shift and pins back to the end on the next
 * content change (the rows the scroll itself mounts are enough). An untrusted wheel event
 * scrolls nothing, so this only gives the transcript the evidence a real wheel would.
 */
function markScrollUpIntent(box: HTMLElement): void {
  box.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true, cancelable: true }));
}

function scrollBy(id: string, label: string, amount: ScrollAmount): EvilCommandDefinition {
  return {
    id,
    label,
    need: "something to scroll here",
    repeatable: true,
    run: (count) => {
      const box = scrollTarget();
      if (!box) {
        return false;
      }
      const top = amount(box) * count;
      if (top < 0) {
        markScrollUpIntent(box);
      }
      box.scrollBy({ top, behavior: "auto" });
      return true;
    },
  };
}

/** A counted `G` or `gg`: go to the nth prompt of yours in the focused chat, from that end. */
function gotoPrompt(n: number, from: PromptGotoFrom): boolean {
  const answer = requestPromptGoto(n, from);
  if (answer === null) {
    showEvilFeedback("No chat here to count prompts in");
    return true;
  }
  const feedback = promptGotoFeedback(answer.target);
  if (feedback !== null) {
    showEvilFeedback(feedback);
  }
  return true;
}

/**
 * A plain `gg`: the chat's first prompt when a transcript jumps to it, silently. True when it
 * jumped; false leaves `gg` to scroll to the top (no chat, no prompt of yours, or the start of the
 * chat is already loaded so the top shows it and anything above it).
 */
function gotoFirstPrompt(): boolean {
  const answer = requestPromptGoto(1, "start", true);
  return answer !== null && answer.scrollTop !== true && answer.target !== null;
}

function scrollToEnd(id: string, label: string, end: "top" | "bottom"): EvilCommandDefinition {
  const description =
    end === "top"
      ? `${label}; in a chat, your first prompt. With a count, that prompt of yours: 3gg, the third.`
      : `${label}. With a count, that prompt of yours from the newest: 1G, the latest.`;
  return {
    id,
    label,
    description,
    need: "something to scroll here",
    takesCount: true,
    run: (count) => {
      if (count > 0) {
        return gotoPrompt(count, end === "top" ? "start" : "end");
      }
      if (end === "top" && gotoFirstPrompt()) {
        return true;
      }
      const box = scrollTarget();
      if (!box) {
        return false;
      }
      // Set scrollTop rather than call scrollTo: React Native Web puts its own scrollTo({x, y})
      // on a ScrollView's node (a file's Markdown preview), which ignores `top`.
      if (end === "top") {
        markScrollUpIntent(box);
      }
      box.scrollTop = end === "top" ? 0 : box.scrollHeight;
      return true;
    },
  };
}

function promptStep(id: string, label: string, key: "ArrowUp" | "ArrowDown") {
  const definition: EvilCommandDefinition = {
    id,
    label,
    aliases: ["prompt", "message", "outline"],
    need: "an agent tab with a prompt of yours",
    repeatable: true,
    run: (count) => {
      for (let i = 0; i < count; i += 1) {
        const event = new KeyboardEvent("keydown", {
          key,
          code: key,
          altKey: true,
          bubbles: true,
          cancelable: true,
        });
        document.dispatchEvent(event);
        const outcome = promptNavigationOutcome(event);
        if (outcome === null) {
          // No transcript in the focused pane answered: say what this needs.
          return i > 0;
        }
        if (outcome === "end") {
          showEvilFeedback(key === "ArrowDown" ? "No newer prompt" : "No older prompt");
          return true;
        }
      }
      return true;
    },
  };
  return definition;
}

export const SCROLL_COMMANDS: readonly EvilCommandDefinition[] = [
  scrollBy("scroll-down", "Scroll down", () => LINE_PX),
  scrollBy("scroll-up", "Scroll up", () => -LINE_PX),
  scrollBy("half-down", "Half a page down", (box) => box.clientHeight / 2),
  scrollBy("half-up", "Half a page up", (box) => -box.clientHeight / 2),
  scrollBy("page-down", "A page down", (box) => box.clientHeight * 0.9),
  scrollBy("page-up", "A page up", (box) => -box.clientHeight * 0.9),
  scrollToEnd("scroll-top", "To the top", "top"),
  scrollToEnd("scroll-bottom", "To the bottom", "bottom"),
  promptStep("prompt-next", "Next prompt of yours", "ArrowDown"),
  promptStep("prompt-prev", "Previous prompt of yours", "ArrowUp"),
];
