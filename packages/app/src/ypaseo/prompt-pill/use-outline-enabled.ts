// YPaseo fork: see YPASEO.md ("Prompt pill"). Whether the Chat Outline is on for a transcript.
// Upstream's web chat rail answers this for web panes; its native rail always says off, because
// native has no rail. The pill needs the prompt index on native too, so this answers for both
// with the same rule the web rail uses: the Chat Outline setting is on and the host serves the
// prompt index. Web keeps the rail's answer, so a web transcript outside a chat pane (where no
// rail surface decides) stays as upstream has it.
import { isWeb } from "@/constants/platform";
import { useSettings } from "@/hooks/use-settings";
import { useSessionStore } from "@/stores/session-store";

export function usePromptOutlineEnabled(serverId: string, railEnabled: boolean): boolean {
  const chatOutlineEnabled = useSettings((settings) => settings.chatOutlineEnabled);
  const supportsChatOutline = useSessionStore(
    (state) => state.sessions[serverId]?.serverInfo?.features?.agentTimelinePromptIndex === true,
  );
  if (isWeb) return railEnabled;
  return chatOutlineEnabled && supportsChatOutline;
}
