// YPaseo fork: see YPASEO.md. The pure half of the permission and question keys: which prompt
// the focused agent shows, which picks the localleader context stack, and which of a permission
// card's buttons a key means. permission.web.ts presses the buttons.

import type { ContextMapName } from "../keymap/keyfile";

export type PromptKind = "permission" | "question";

interface PendingPrompt {
  agentId: string;
  request: { kind?: string };
}

/** The prompt an agent waits on: a question form, a permission card, or none. */
export function promptKindFor(
  pending: Iterable<PendingPrompt> | null,
  agentId: string | null,
): PromptKind | null {
  if (!pending || !agentId) {
    return null;
  }
  let kind: PromptKind | null = null;
  for (const prompt of pending) {
    if (prompt.agentId !== agentId) {
      continue;
    }
    if (prompt.request.kind === "question") {
      return "question";
    }
    kind = "permission";
  }
  return kind;
}

/** The context maps for an agent tab, most specific first: its prompt above the agent map. */
export function agentContexts(prompt: PromptKind | null): ContextMapName[] {
  return prompt ? [prompt, "agent"] : ["agent"];
}

export type PermissionChoice = "allow" | "deny" | "always";

export interface PermissionButton {
  testId: string;
  label: string;
}

const ALWAYS = /\balways\b/i;

/** Which of a permission card's buttons a choice presses, by the card's own test ids:
 * `permission-request-accept` and `-deny`, and `-action-<id>` for the provider's extra actions
 * ("Allow always"). Null when the card does not offer it. */
export function permissionButtonFor(
  buttons: readonly PermissionButton[],
  choice: PermissionChoice,
): PermissionButton | null {
  if (choice === "deny") {
    return buttons.find((button) => button.testId === "permission-request-deny") ?? null;
  }
  if (choice === "always") {
    return (
      buttons.find(
        (button) =>
          button.testId.startsWith("permission-request-action-") &&
          (ALWAYS.test(button.label) || ALWAYS.test(button.testId.replaceAll(/[-_]/g, " "))),
      ) ?? null
    );
  }
  const accept = buttons.find((button) => button.testId === "permission-request-accept");
  if (accept) {
    return accept;
  }
  // A provider that names its own allow-once action: the first extra action that is not "always".
  return (
    buttons.find(
      (button) =>
        button.testId.startsWith("permission-request-action-") && !ALWAYS.test(button.label),
    ) ?? null
  );
}
