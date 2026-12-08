/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * What the user can do with a message the outbox holds: send it again, take it back into the
 * composer, or drop it.
 */
import type { UserComposerAttachment } from "@/attachments/types";
import { appendComposerText } from "@/composer/submit";
import { useStagedProviderSwitchStore } from "@/composer/provider-switch";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { generateMessageId } from "@/types/stream";
import { retryEntry, type OutboxEntry } from "./model";
import { getOutboxEntry, removeOutboxEntry, updateOutboxEntry } from "./store";

/** Whether the user may act on the entry now: not while an attempt is in flight. */
export function canActOnOutboxEntry(entry: OutboxEntry): boolean {
  return entry.state !== "sending";
}

export function canRetryOutboxEntry(entry: OutboxEntry): boolean {
  return entry.state === "failed" && entry.failure !== "attachments_not_saved";
}

/** Sends a failed entry again; the runner picks it up. */
export function retryOutboxEntry(messageId: string): void {
  updateOutboxEntry(messageId, (entry) => retryEntry(entry, generateMessageId));
}

export function discardOutboxEntry(messageId: string): void {
  const entry = getOutboxEntry(messageId);
  if (!entry || !canActOnOutboxEntry(entry)) return;
  removeOutboxEntry(messageId);
}

/** The entry's attachments as the composer holds them. */
export function outboxComposerAttachments(entry: OutboxEntry): UserComposerAttachment[] {
  return [
    ...entry.wire.images.map((metadata): UserComposerAttachment => ({ kind: "image", metadata })),
    ...entry.wire.attachments.map(
      (attachment): UserComposerAttachment => ({ kind: "agent_attachment", attachment }),
    ),
  ];
}

/**
 * Moves the entry back into its chat's composer, after anything typed there, with its
 * attachments and provider switch, and drops it from the outbox.
 */
export function editOutboxEntry(messageId: string): boolean {
  const entry = getOutboxEntry(messageId);
  if (!entry || !canActOnOutboxEntry(entry)) return false;
  const draftKey = buildDraftStoreKey({ serverId: entry.serverId, agentId: entry.agentId });
  const drafts = useDraftStore.getState();
  let text = entry.text;
  drafts.updateDraftInput({
    draftKey,
    update: (current) => {
      text = appendComposerText(current.text, entry.text);
      return {
        text,
        attachments: [...current.attachments, ...outboxComposerAttachments(entry)],
      };
    },
  });
  // Shows the text in an input that is on screen now.
  drafts.replaceDraftText({ draftKey, text });
  if (entry.providerSwitch) {
    useStagedProviderSwitchStore
      .getState()
      .stage(entry.serverId, entry.agentId, entry.providerSwitch);
  }
  // The draft now holds the images, so dropping the entry cannot let them be collected.
  removeOutboxEntry(messageId);
  return true;
}
