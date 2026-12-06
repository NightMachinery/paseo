// YPaseo fork: see YPASEO.md and ./prompt-navigation.ts.
import { useEffect, useRef } from "react";
import type { ChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { hasActiveOverlay } from "@/keyboard";
import { usePaneFocus } from "@/panels/pane-context";
import { isImeComposingKeyboardEvent } from "@/utils/keyboard-ime";
import {
  notePromptGotoAnswer,
  notePromptNavigationOutcome,
  plainGotoScrollsTop,
  PROMPT_GOTO_EVENT,
  promptGotoTarget,
  type PromptGotoRequest,
  promptNavigationDirection,
  promptNavigationFrom,
  promptNavigationTarget,
  type PromptJump,
} from "./prompt-navigation";

// Keys typed into the composer, a terminal or any other text field keep their
// usual meaning there (on macOS, Alt+Up/Down move to the paragraph's ends).
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const editable = target.closest("input, textarea, [contenteditable]");
  if (!editable) {
    return false;
  }
  const tagName = editable.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea") {
    return true;
  }
  return editable.getAttribute("contenteditable")?.toLowerCase() !== "false";
}

export interface PromptNavigationKeysOptions {
  /** Whether the transcript has older history to load or reveal above what it shows. */
  hasOlderHistory: boolean;
}

export function usePromptNavigationKeys(
  outline: ChatOutline,
  { hasOlderHistory }: PromptNavigationKeysOptions,
): void {
  const { isInteractive } = usePaneFocus();
  const active = useRetainedPanelActive();
  const { prompts, activePrompt, jumpToPrompt } = outline;
  const lastJump = useRef<PromptJump | null>(null);

  useEffect(() => {
    if (!active || !isInteractive || prompts.length === 0) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || hasActiveOverlay() || isImeComposingKeyboardEvent(event)) {
        return;
      }
      const direction = promptNavigationDirection(event);
      if (!direction || isEditableTarget(event.target)) {
        return;
      }
      const activeSeq = activePrompt.getActiveSeq();
      const now = performance.now();
      const target = promptNavigationTarget(
        prompts.map((prompt) => prompt.seq),
        promptNavigationFrom(activeSeq, lastJump.current, now),
        direction,
      );
      event.preventDefault();
      notePromptNavigationOutcome(event, target === null ? "end" : "moved");
      if (target !== null) {
        lastJump.current = { from: activeSeq, to: target, at: now };
        jumpToPrompt(target);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, activePrompt, isInteractive, jumpToPrompt, prompts]);

  // Evil's counted G and gg, and plain gg (scroll.web.ts). Unlike the keys above it answers in a
  // chat without prompts too, so the sender can say there are none.
  useEffect(() => {
    if (!active || !isInteractive) {
      return;
    }
    const onGoto = (event: Event) => {
      if (event.defaultPrevented || !(event instanceof CustomEvent)) {
        return;
      }
      const { n, from, plain } = event.detail as PromptGotoRequest;
      const target = promptGotoTarget(
        prompts.map((prompt) => prompt.seq),
        n,
        from,
      );
      event.preventDefault();
      if (plain && plainGotoScrollsTop(prompts.length, hasOlderHistory)) {
        notePromptGotoAnswer(event, { target, scrollTop: true });
        return;
      }
      notePromptGotoAnswer(event, { target });
      if (target !== null) {
        lastJump.current = {
          from: activePrompt.getActiveSeq(),
          to: target.seq,
          at: performance.now(),
        };
        jumpToPrompt(target.seq);
      }
    };
    document.addEventListener(PROMPT_GOTO_EVENT, onGoto);
    return () => document.removeEventListener(PROMPT_GOTO_EVENT, onGoto);
  }, [active, activePrompt, hasOlderHistory, isInteractive, jumpToPrompt, prompts]);
}
