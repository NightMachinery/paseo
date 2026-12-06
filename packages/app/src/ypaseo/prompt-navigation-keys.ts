// YPaseo fork: see YPASEO.md. Prompt navigation keys are web and desktop only.
import type { ChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";

export interface PromptNavigationKeysOptions {
  hasOlderHistory: boolean;
}

export function usePromptNavigationKeys(
  _outline: ChatOutline,
  _options: PromptNavigationKeysOptions,
): void {}
