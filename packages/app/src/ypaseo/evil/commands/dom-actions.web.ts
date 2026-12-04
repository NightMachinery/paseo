// YPaseo fork: see YPASEO.md. Small DOM helpers for commands that press a stock button or menu
// item when no store or dispatcher action does the same thing: find a visible element by test id or
// by its accessible name, press it, or open a menu and press one of its items.
import { getShortcutOs } from "@/utils/shortcut-platform";
import { isVisible } from "../engine/focus.web";
import { showEvilFeedback } from "../engine/store";
import { clickWhenShown, closeOpenMenu, openContextMenuAt } from "./list-adapters.web";

/** The first visible element with one of these test ids, searched in order, inside root. */
export function visibleTestId(
  ids: readonly string[],
  root: ParentNode | null = document,
): HTMLElement | null {
  if (!root) {
    return null;
  }
  for (const id of ids) {
    const found = [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)].find(isVisible);
    if (found) {
      return found;
    }
  }
  return null;
}

/** The last visible button inside root whose accessible name is label. */
export function visibleButtonNamed(label: string, root: ParentNode | null): HTMLElement | null {
  if (!root) {
    return null;
  }
  const buttons = [...root.querySelectorAll<HTMLElement>('[role="button"], button')];
  return buttons.findLast((b) => b.getAttribute("aria-label") === label && isVisible(b)) ?? null;
}

/** Presses the first visible element with one of these test ids; false when none is shown. */
export function pressTestId(ids: readonly string[], root: ParentNode | null = document): boolean {
  const element = visibleTestId(ids, root);
  if (!element) {
    return false;
  }
  element.click();
  return true;
}

export const MENU_ITEM_TEXT = { missing: "That action is not in this menu here" } as const;

/**
 * Opens a menu (trigger: "click" for a dropdown button, "context" for a right-click menu) and
 * presses the first of the items, by test id, that it shows. The menu's own handler runs, with its
 * confirmation. Says so on the status line when the menu does not offer any of them.
 */
export function pressMenuItem(input: {
  trigger: HTMLElement;
  open: "click" | "context";
  items: readonly string[];
}): boolean {
  if (input.open === "click") {
    input.trigger.click();
  } else {
    openContextMenuAt(input.trigger);
  }
  clickWhenShown(
    () => visibleTestId(input.items),
    () => {
      closeOpenMenu();
      showEvilFeedback(MENU_ITEM_TEXT.missing);
    },
  );
  return true;
}

/** Sends a keydown to target the way a key press would, for a stock listener that owns the key. */
export function sendKeyTo(
  target: EventTarget,
  init: Pick<KeyboardEventInit, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
): boolean {
  const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

/** A key with the platform's primary modifier (Cmd on a Mac, Ctrl elsewhere), as stock reads it. */
export function primaryChord(
  letter: string,
): Pick<KeyboardEventInit, "key" | "code" | "metaKey" | "ctrlKey"> {
  const meta = getShortcutOs() === "mac";
  return { key: letter, code: `Key${letter.toUpperCase()}`, metaKey: meta, ctrlKey: !meta };
}
