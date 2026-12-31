// YPaseo fork: see YPASEO.md (chat defaults). How the chats of a provider are shown when nobody says
// otherwise: `agents.providers.<id>.chat` in config.json becomes labels of each new chat.
import { CHAT_DISPLAY_LABEL, FOLLOW_REPLY_LABEL } from "@getpaseo/protocol/agent-labels";
import type { ProviderOverride } from "@getpaseo/protocol/provider-config";

/** A provider that extends another does as that one does, unless it has a setting of its own. */
export function chatDefaultLabels(
  provider: string,
  base: string | null,
  overrides: Record<string, ProviderOverride>,
): Record<string, string> {
  const chat = overrides[provider]?.chat ?? (base ? overrides[base]?.chat : undefined);
  return {
    ...(chat?.chatDisplay ? { [CHAT_DISPLAY_LABEL]: chat.chatDisplay } : {}),
    ...(chat?.followReply ? { [FOLLOW_REPLY_LABEL]: chat.followReply } : {}),
  };
}
