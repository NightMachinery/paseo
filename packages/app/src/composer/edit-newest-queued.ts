import { useCallback } from "react";
import type { PaseoAgentQueueItem } from "@getpaseo/client";
import { useAgentQueue } from "@/agent-queue";
import type { AgentQueueSnapshot } from "@/agent-queue/model";
import type { ComposerKeyPressEvent } from "@/composer/input/input";
import { editQueuedMessage, type RestoredQueuedMessage } from "@/composer/queue/actions";
import { shouldEditNewestQueuedMessage } from "@/composer/recall";

/**
 * YPaseo fork: see YPASEO.md ("Up in an empty composer edits the newest queued message").
 * The newest message the user queued that the host has not started sending: the one the queue
 * track's Edit button would take back.
 */
export function newestEditableQueuedMessage(
  queue: Pick<AgentQueueSnapshot, "items" | "busy">,
): PaseoAgentQueueItem | null {
  for (let index = queue.items.length - 1; index >= 0; index -= 1) {
    const item = queue.items[index]!;
    if (item.sender.kind !== "user") continue;
    if (item.state === "dispatching" || queue.busy.has(item.id)) continue;
    return item;
  }
  return null;
}

/**
 * Returns a key handler: plain Up in an empty composer, with no draft attachments, edits the
 * newest queued message through the queue's Edit action and returns true. Any other key returns
 * false and leaves the event alone.
 */
export function useEditNewestQueuedMessage(input: {
  serverId: string;
  agentId: string;
  enabled: boolean;
  hasAttachments: boolean;
  restore: (message: RestoredQueuedMessage) => void;
  alreadySending: () => void;
  onError: (error: unknown) => void;
}): (event: ComposerKeyPressEvent) => boolean {
  const { serverId, agentId, enabled, hasAttachments, restore, alreadySending, onError } = input;
  const { model, queue } = useAgentQueue(serverId, agentId, { enabled });
  return useCallback(
    (event: ComposerKeyPressEvent) => {
      if (!enabled) return false;
      const newest = newestEditableQueuedMessage(queue);
      if (!newest) return false;
      if (!shouldEditNewestQueuedMessage(event, { queuedCount: 1, hasAttachments })) return false;
      event.preventDefault();
      editQueuedMessage({ model, messageId: newest.id, restore, alreadySending }).catch(onError);
      return true;
    },
    [alreadySending, enabled, hasAttachments, model, onError, queue, restore],
  );
}
