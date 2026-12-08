/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * The message outbox holds every message the user sent from a chat composer until the host proves
 * it has it: the host's accepted answer to the send, or the canonical timeline row of that
 * message id. Nothing here talks to storage or to a host; `store.ts` persists entries and
 * `runner.ts` sends them.
 */
import type { AttachmentMetadata } from "@/attachments/types";
import type { StagedProviderSwitch } from "@/composer/provider-switch";
import type { AgentAttachment, UploadedFileAttachment } from "@getpaseo/protocol/messages";

/** How the user asked the host to take the message; a resend asks the same way. */
export type OutboxSendMode =
  | { kind: "send"; activeTurnBehavior?: "steer" | "interrupt" }
  | { kind: "queue" };

/**
 * - `sending`: a send is in flight right now (the composer's own first send, or the runner's).
 * - `pending`: not proven delivered, and nothing in flight; sent again when the host is reachable.
 * - `failed`: the host answered and refused, or the message cannot be sent as saved. Waits for
 *   the user to retry, edit or discard it.
 */
export type OutboxEntryState = "sending" | "pending" | "failed";

/**
 * Why a failed entry failed.
 * - `rejected`: the host refused the message (unknown agent, invalid request, ...).
 * - `uncertain`: the host cannot tell whether an earlier attempt reached the agent; sending the
 *   same id again is refused, so a retry sends it as a new message.
 * - `attachments_not_saved`: the attachments were too large to save on this device and the app
 *   restarted before they were delivered; the user must add them again.
 */
export type OutboxFailure = "rejected" | "uncertain" | "attachments_not_saved";

export interface OutboxWirePayload {
  /** Local images, uploaded (or inlined, for old hosts) at send time. */
  images: AttachmentMetadata[];
  attachments: AgentAttachment[];
}

export interface OutboxEntry {
  serverId: string;
  agentId: string;
  /** Generated once, at the first send; every resend reuses it so the host can deduplicate. */
  messageId: string;
  text: string;
  /** Empty when `attachmentsNotSaved`: they live only in memory for this run of the app. */
  wire: OutboxWirePayload;
  /**
   * The images as the host first received them. A resend must carry the very same upload ids,
   * or the host reads it as a different request under the same message id.
   */
  uploadedImages?: UploadedFileAttachment[];
  attachmentsNotSaved?: boolean;
  mode: OutboxSendMode;
  providerSwitch?: StagedProviderSwitch;
  createdAt: number;
  state: OutboxEntryState;
  failure?: OutboxFailure;
  error?: string;
}

/** What one send attempt proved. */
export type OutboxAttemptOutcome =
  | { kind: "delivered" }
  /** No answer: disconnected, timed out, or the host never got it. Send again later. */
  | { kind: "unknown"; error?: string }
  | { kind: "failed"; failure: OutboxFailure; error?: string };

export function outboxChatKey(serverId: string, agentId: string): string {
  return `${serverId}\u0000${agentId}`;
}

function isWaiting(entry: OutboxEntry): boolean {
  return entry.state === "sending" || entry.state === "pending";
}

function byCreation(left: OutboxEntry, right: OutboxEntry): number {
  return left.createdAt - right.createdAt || left.messageId.localeCompare(right.messageId);
}

/** This chat's entries, oldest first. */
export function chatEntries(
  entries: Readonly<Record<string, OutboxEntry>>,
  serverId: string,
  agentId: string,
): OutboxEntry[] {
  return Object.values(entries)
    .filter((entry) => entry.serverId === serverId && entry.agentId === agentId)
    .sort(byCreation);
}

/**
 * Whether a new message of this chat must wait behind an earlier one. A failed entry waits for
 * the user, not in line, so it holds nothing back.
 */
export function hasEarlierWaitingEntry(
  entries: Readonly<Record<string, OutboxEntry>>,
  entry: Pick<OutboxEntry, "serverId" | "agentId" | "messageId">,
): boolean {
  return chatEntries(entries, entry.serverId, entry.agentId).some(
    (candidate) => candidate.messageId !== entry.messageId && isWaiting(candidate),
  );
}

/**
 * The entry of this chat to send next, or null. Entries go out one at a time in creation order:
 * while any of the chat's entries is in flight, none is due, and only the oldest pending entry
 * can be.
 */
export function nextDueEntry(
  entries: Readonly<Record<string, OutboxEntry>>,
  serverId: string,
  agentId: string,
): OutboxEntry | null {
  const oldest = chatEntries(entries, serverId, agentId).find(isWaiting);
  return oldest?.state === "pending" ? oldest : null;
}

/** Chats with an entry due to send, per server. */
export function chatsWithDueEntries(
  entries: Readonly<Record<string, OutboxEntry>>,
): Array<{ serverId: string; agentId: string }> {
  const seen = new Map<string, { serverId: string; agentId: string }>();
  for (const entry of Object.values(entries)) {
    if (entry.state !== "pending") continue;
    seen.set(outboxChatKey(entry.serverId, entry.agentId), {
      serverId: entry.serverId,
      agentId: entry.agentId,
    });
  }
  return [...seen.values()].filter(
    ({ serverId, agentId }) => nextDueEntry(entries, serverId, agentId) !== null,
  );
}

/**
 * The entry after an attempt ended, or null when it is delivered and leaves the outbox. An
 * attempt that ended for an entry no longer sending (discarded, or already proven delivered by
 * its canonical row) changes nothing.
 */
export function settleAttempt(
  entry: OutboxEntry,
  outcome: OutboxAttemptOutcome,
): OutboxEntry | null {
  if (outcome.kind === "delivered") return null;
  if (entry.state !== "sending") return entry;
  if (outcome.kind === "unknown") {
    const { failure: _failure, ...rest } = entry;
    return { ...rest, state: "pending", ...(outcome.error ? { error: outcome.error } : {}) };
  }
  return {
    ...entry,
    state: "failed",
    failure: outcome.failure,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

/**
 * What a saved entry is when the app starts. An attempt that was in flight died with the previous
 * run, so it is pending again; one whose attachments were only in memory cannot be sent as saved.
 */
export function restoreEntry(entry: OutboxEntry): OutboxEntry {
  if (entry.state === "failed") return entry;
  if (entry.attachmentsNotSaved) {
    return { ...entry, state: "failed", failure: "attachments_not_saved" };
  }
  return entry.state === "sending" ? { ...entry, state: "pending" } : entry;
}

/**
 * The entry the user's Retry sends. The host keys a message by its id; after it refused that id
 * as of unknown outcome, the same id is refused again, so the retry becomes a new message.
 */
export function retryEntry(entry: OutboxEntry, freshMessageId: () => string): OutboxEntry {
  // Without its attachments it would send something else; only Edit or Discard apply.
  if (entry.state !== "failed" || entry.failure === "attachments_not_saved") return entry;
  const { failure, error: _error, ...rest } = entry;
  return {
    ...rest,
    state: "pending",
    ...(failure === "uncertain" ? { messageId: freshMessageId(), uploadedImages: undefined } : {}),
  };
}

/** Ids of the timeline's canonical user rows; a row the app added itself has no cursor yet. */
export function deliveredIdsInTimeline(
  items: ReadonlyArray<{
    kind: string;
    clientMessageId?: string;
    messageId?: string;
    timelineCursor?: unknown;
  }>,
  candidates: ReadonlySet<string>,
): string[] {
  const found: string[] = [];
  for (const item of items) {
    if (item.kind !== "user_message") continue;
    const canonical = item.messageId !== undefined || item.timelineCursor !== undefined;
    if (!canonical) continue;
    for (const id of [item.clientMessageId, item.messageId]) {
      if (id !== undefined && candidates.has(id)) found.push(id);
    }
  }
  return found;
}

/** Image attachments the outbox still needs on this device, for the attachment GC. */
export function outboxAttachmentIds(entries: Readonly<Record<string, OutboxEntry>>): string[] {
  return Object.values(entries).flatMap((entry) => entry.wire.images.map((image) => image.id));
}
