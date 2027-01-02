// YPaseo fork: see YPASEO.md. The way from one box to the next: down the chat, then to its composer.
import { useEffect } from "react";
import type { RefObject } from "react";
import type { EditingTextInputHandle } from "@/components/ui/text-input";

export const EXERCISE_BOX = '[data-testid="exercise-box"]';

const elementOf = (box: RefObject<EditingTextInputHandle | null>) =>
  box.current?.getNativeRef() as HTMLTextAreaElement | null | undefined;

/** Returns whether there was somewhere to go. */
export function focusNextBox(box: RefObject<EditingTextInputHandle | null>, step: 1 | -1): boolean {
  const element = elementOf(box);
  const chat = element?.closest('[data-testid="agent-chat-scroll"]');
  if (!element || !chat) return false;
  const boxes = [...chat.querySelectorAll<HTMLElement>(EXERCISE_BOX)];
  const next = boxes[boxes.indexOf(element) + step];
  if (next) {
    next.focus();
    next.scrollIntoView({ block: "nearest" });
    return true;
  }
  if (step < 0) return false;
  // The first ancestor that holds a composer is this chat's pane.
  for (let pane = chat.parentElement; pane; pane = pane.parentElement) {
    const composer = pane.querySelector<HTMLElement>(
      '[data-testid="message-input-root"] [data-prompt-editor][contenteditable="true"]',
    );
    if (!composer) continue;
    composer.focus();
    return true;
  }
  return false;
}

/** A text area does not grow with its text by itself: in height, or in width too. */
export function useFittingBox(
  box: RefObject<EditingTextInputHandle | null>,
  text: string,
  inWidth: boolean,
): void {
  useEffect(() => {
    const element = elementOf(box);
    if (!element) return;
    if (inWidth && CSS.supports("field-sizing", "content")) {
      element.style.setProperty("field-sizing", "content");
      return;
    }
    element.style.height = "0";
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, [box, text, inWidth]);
}
