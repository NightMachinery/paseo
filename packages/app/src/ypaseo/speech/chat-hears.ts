// YPaseo fork: see YPASEO.md. Whether the model that answers this chat can listen to a recording.
import { useShallow } from "zustand/shallow";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { composerAcceptsAudio } from "@/composer/audio-input";
import { useStagedProviderSwitch } from "@/composer/provider-switch/store";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { useSessionStore } from "@/stores/session-store";

/** Null while that is not known, and outside a chat. */
export function useChatHears(): boolean | null {
  const { serverId = "", agentId = "" } = useAssistantFileLinkEnvironment();
  const { provider, model, cwd, hostSupportsAudio } = useSessionStore(
    useShallow((state) => {
      const session = state.sessions[serverId];
      const agent = session?.agents?.get(agentId);
      return {
        provider: agent?.provider ?? null,
        model: agent?.model ?? null,
        cwd: agent?.cwd ?? null,
        hostSupportsAudio: session?.serverInfo?.features?.audioAttachments === true,
      };
    }),
  );
  const staged = useStagedProviderSwitch(serverId, agentId);
  const { entries } = useProvidersSnapshot(serverId || null, { cwd, enabled: provider !== null });
  if (!provider || !entries) return null;
  return composerAcceptsAudio({
    hostSupportsAudio,
    stagedSwitch: staged?.provider === provider ? null : staged,
    agent: { provider, model },
    providerEntries: entries,
  });
}
