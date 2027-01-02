import { useDraftStore } from "@/stores/draft-store";
import { useSessionStore } from "@/stores/session-store";
import { formatDictationInsertion } from "@/composer/input/state";
import { daemonConfigQueryKey } from "@/data/daemon-config";
import { queryClient } from "@/data/query-client";
import type { MutableDaemonConfig } from "@getpaseo/protocol/messages";
import type { DaemonDictationClientSource } from "./daemon-transport-client";

/** Follows the host's client from the store, so a dictation reconnects without its composer. */
export function subscribeHostClient(
  serverId: string,
  listener: (client: DaemonDictationClientSource | null) => void,
): () => void {
  const readClient = () => useSessionStore.getState().sessions[serverId]?.client ?? null;
  let client = readClient();
  listener(client);
  return useSessionStore.subscribe(() => {
    const next = readClient();
    if (next === client) {
      return;
    }
    client = next;
    listener(client);
  });
}

/** Adds a transcript to a draft whose composer is not there to take it. */
export function appendTranscriptToDraft(input: {
  draftKey: string;
  text: string;
  serverId: string;
}): void {
  const config = queryClient.getQueryData<MutableDaemonConfig>(
    daemonConfigQueryKey(input.serverId),
  );
  useDraftStore.getState().updateDraftText({
    draftKey: input.draftKey,
    update: (current) =>
      formatDictationInsertion(current, input.text, config?.features?.dictation.wrap).draft,
  });
}
