// YPaseo fork: see YPASEO.md. Localleader keys for a pending permission card and question form
// in the focused agent tab (`:permission`, `:question`). The card's buttons answer through their
// own component-local request (agent-stream/view.tsx); there is no store action to call, so evil
// presses the buttons, found by their test ids inside the focused pane. That keeps the card's
// spinner, error and double-press guard exactly as a click.

import { focusedPrompt, isVisible, regionElement } from "../engine/focus.web";
import { useEvilUiStore } from "../engine/store";
import {
  permissionButtonFor,
  type PermissionButton,
  type PermissionChoice,
} from "./permission-prompt";
import type { EvilCommandDefinition } from "./registry";

const BUTTONS =
  '[data-testid="permission-request-accept"], [data-testid="permission-request-deny"], ' +
  '[data-testid^="permission-request-action-"]';

/** The pane of the focused agent tab (in the main area or moved to the explorer). */
function paneOfPrompt(): HTMLElement | null {
  return regionElement(useEvilUiStore.getState().region);
}

function hasPrompt(kind: "permission" | "question"): () => boolean {
  return () => focusedPrompt(useEvilUiStore.getState().region) === kind;
}

function visibleButtons(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(BUTTONS)].filter(isVisible);
}

function labelOf(element: HTMLElement): string {
  return (element.innerText || element.getAttribute("aria-label") || "").trim();
}

function answerPermission(choice: PermissionChoice): boolean {
  const pane = paneOfPrompt();
  if (!pane) {
    return false;
  }
  const elements = visibleButtons(pane);
  const buttons: PermissionButton[] = elements.map((element) => ({
    testId: element.getAttribute("data-testid") ?? "",
    label: labelOf(element),
  }));
  const button = permissionButtonFor(buttons, choice);
  const element = button ? elements[buttons.indexOf(button)] : null;
  if (!element || element.matches(":disabled, [aria-disabled='true']")) {
    return false;
  }
  element.click();
  return true;
}

function questionCard(): HTMLElement | null {
  const pane = paneOfPrompt();
  const cards = pane
    ? [...pane.querySelectorAll<HTMLElement>('[data-testid="question-form-card"]')]
    : [];
  return cards.find(isVisible) ?? null;
}

/** Picks the nth option (1-based) of the question shown. */
function pickOption(n: number): boolean {
  const card = questionCard();
  const options = card
    ? [...card.querySelectorAll<HTMLElement>('[role="radio"], [role="checkbox"]')].filter(isVisible)
    : [];
  const option = options[n - 1];
  if (!option) {
    return false;
  }
  option.click();
  return true;
}

/** Focuses the free-text answer of the question shown (Insert mode). */
function focusAnswer(): boolean {
  const card = questionCard();
  const input = card?.querySelector<HTMLElement>("textarea, input:not([type=hidden])") ?? null;
  if (!input || !isVisible(input)) {
    return false;
  }
  input.focus();
  return true;
}

const PERMISSION_NEED = "a pending permission request in the focused agent tab";
const QUESTION_NEED = "a pending question in the focused agent tab";

function optionCommand(n: number): EvilCommandDefinition {
  return {
    id: `question-option-${n}`,
    label: `Pick answer ${n}`,
    when: hasPrompt("question"),
    need: QUESTION_NEED,
    palette: n <= 3,
    run: () => pickOption(n),
  };
}

export const PERMISSION_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "permission-allow",
    label: "Allow the request once",
    aliases: ["yes", "accept", "approve", "implement"],
    when: hasPrompt("permission"),
    need: PERMISSION_NEED,
    run: () => answerPermission("allow"),
  },
  {
    id: "permission-deny",
    label: "Deny the request",
    aliases: ["no", "reject", "dismiss"],
    when: hasPrompt("permission"),
    need: PERMISSION_NEED,
    run: () => answerPermission("deny"),
  },
  {
    id: "permission-always",
    label: "Always allow this",
    aliases: ["allow always"],
    when: hasPrompt("permission"),
    need: PERMISSION_NEED,
    run: () => answerPermission("always"),
  },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(optionCommand),
  {
    id: "question-answer",
    label: "Type an answer to the question",
    aliases: ["other", "free text"],
    when: hasPrompt("question"),
    need: QUESTION_NEED,
    typing: true,
    run: focusAnswer,
  },
];
