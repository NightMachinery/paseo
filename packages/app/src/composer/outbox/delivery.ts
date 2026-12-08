/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * Sends an outbox entry through the composer's own send functions, with the entry's message id,
 * attachments and uploads, and reads what the attempt proved.
 */
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import {
  dispatchComposerAgentMessage,
  enqueueComposerAgentMessage,
  type ComposerSendClient,
  type MessageSubmissionWriter,
  type OutboxDelivery,
} from "@/composer/actions";
import {
  splitComposerAttachmentsForSubmit,
  type ComposerAttachmentSubmitFormat,
} from "@/composer/attachments/submit";
import type { ComposerAttachment } from "@/attachments/types";
import type { StagedProviderSwitch } from "@/composer/provider-switch";
import { generateMessageId } from "@/types/stream";
import {
  hasEarlierWaitingEntry,
  settleAttempt,
  type OutboxAttemptOutcome,
  type OutboxEntry,
} from "./model";
import {
  getOutboxEntry,
  recordOutboxEntry,
  removeOutboxEntry,
  setOutboxUploadedImages,
  updateOutboxEntry,
  useMessageOutboxStore,
} from "./store";
import type { AgentInputOutbox, AgentInputOutboxTicket } from "@/composer/submit";

/** The host refused this message id because an earlier attempt's outcome is unknown to it. */
const HOST_OUTCOME_UNKNOWN = "agent_request_outcome_unknown";
/** The host holds a different request under this message id. */
const HOST_KEY_CONFLICT = "agent_request_key_conflict";

function errorMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return undefined;
}

/**
 * What a failed send attempt proved. Only an answer from the host is proof: a lost connection or
 * a timeout says nothing about whether the host got the message, so it is sent again later.
 */
export function classifySendError(error: unknown): OutboxAttemptOutcome {
  const message = errorMessage(error);
  if (error instanceof Error && error.name === "DaemonConnectionError") {
    return { kind: "unknown", ...(message ? { error: message } : {}) };
  }
  if (message?.includes(HOST_OUTCOME_UNKNOWN) || message?.includes(HOST_KEY_CONFLICT)) {
    return { kind: "failed", failure: "uncertain", ...(message ? { error: message } : {}) };
  }
  return { kind: "failed", failure: "rejected", ...(message ? { error: message } : {}) };
}

/** Applies an attempt's outcome to the entry, if it is still in the outbox. */
export function settleOutboxAttempt(messageId: string, outcome: OutboxAttemptOutcome): void {
  updateOutboxEntry(messageId, (entry) => settleAttempt(entry, outcome));
}

export function outboxDeliveryFor(entry: OutboxEntry): OutboxDelivery {
  return {
    messageId: entry.messageId,
    wire: entry.wire,
    ...(entry.uploadedImages ? { uploadedImages: entry.uploadedImages } : {}),
    onImagesUploaded: (uploaded) => setOutboxUploadedImages(entry.messageId, uploaded),
  };
}

export interface OutboxSendContext {
  client: ComposerSendClient;
  submission: MessageSubmissionWriter;
  /** The host took the message together with a provider switch. */
  onProviderSwitchCommitted?: (agent: AgentSnapshotPayload | undefined) => void | Promise<void>;
  onProviderSwitchQueued?: () => void;
}

/** One attempt to send a saved entry, the way the user first sent it. */
export async function sendOutboxEntry(
  entry: OutboxEntry,
  context: OutboxSendContext,
): Promise<OutboxAttemptOutcome> {
  const outbox = outboxDeliveryFor(entry);
  try {
    if (entry.mode.kind === "queue") {
      await enqueueComposerAgentMessage({
        client: context.client,
        agentId: entry.agentId,
        text: entry.text,
        attachments: [],
        stagedProviderSwitch: entry.providerSwitch ?? null,
        onProviderSwitchQueued: context.onProviderSwitchQueued,
        outbox,
      });
    } else {
      await dispatchComposerAgentMessage({
        client: context.client,
        agentId: entry.agentId,
        text: entry.text,
        attachments: [],
        submission: context.submission,
        stagedProviderSwitch: entry.providerSwitch ?? null,
        onProviderSwitchCommitted: context.onProviderSwitchCommitted,
        onProviderSwitchQueued: context.onProviderSwitchQueued,
        ...(entry.mode.activeTurnBehavior
          ? { activeTurnBehavior: entry.mode.activeTurnBehavior }
          : {}),
        outbox,
      });
    }
    return { kind: "delivered" };
  } catch (error) {
    return classifySendError(error);
  }
}

let lastCreatedAt = 0;

/** Creation times only increase, so two sends in the same millisecond keep their order. */
function nextCreatedAt(now: number): number {
  lastCreatedAt = Math.max(now, lastCreatedAt + 1);
  return lastCreatedAt;
}

/**
 * The outbox as the chat composer uses it: it saves each message before the composer clears and
 * then follows the composer's own send of it.
 */
export function createComposerOutbox(input: {
  serverId: string;
  agentId: string;
  attachmentSubmitFormat: ComposerAttachmentSubmitFormat;
  activeTurnBehavior: "steer" | "interrupt";
  /** The provider switch the send carries, for a queued or a direct send. */
  providerSwitchFor: (queue: boolean) => StagedProviderSwitch | null;
  now?: () => number;
}): AgentInputOutbox<ComposerAttachment> {
  return {
    record: ({ message, attachments, queue }) => {
      const wire = splitComposerAttachmentsForSubmit(attachments, {
        format: input.attachmentSubmitFormat,
      });
      const providerSwitch = input.providerSwitchFor(queue);
      const base: OutboxEntry = {
        serverId: input.serverId,
        agentId: input.agentId,
        messageId: generateMessageId(),
        text: message,
        wire,
        mode: queue
          ? { kind: "queue" }
          : { kind: "send", activeTurnBehavior: input.activeTurnBehavior },
        ...(providerSwitch ? { providerSwitch } : {}),
        createdAt: nextCreatedAt((input.now ?? Date.now)()),
        state: "sending",
      };
      const deferred = hasEarlierWaitingEntry(useMessageOutboxStore.getState().entries, base);
      const entry: OutboxEntry = deferred ? { ...base, state: "pending" } : base;
      const ticket: AgentInputOutboxTicket = {
        messageId: entry.messageId,
        deferred,
        saved: recordOutboxEntry(entry),
        settle: (error) => {
          const outcome: OutboxAttemptOutcome =
            error === undefined ? { kind: "delivered" } : classifySendError(error);
          if (outcome.kind === "failed" && outcome.failure === "rejected") {
            // The user is at the composer: it takes the refused message back, with the error.
            removeOutboxEntry(entry.messageId);
            return "released";
          }
          if (getOutboxEntry(entry.messageId)) settleOutboxAttempt(entry.messageId, outcome);
          return "kept";
        },
      };
      return ticket;
    },
  };
}

/** The message as the composer's send functions take it, for the composer's first attempt. */
export function composerOutboxDelivery(messageId: string | undefined): OutboxDelivery | undefined {
  const entry = messageId ? getOutboxEntry(messageId) : undefined;
  return entry ? outboxDeliveryFor(entry) : undefined;
}

export { generateMessageId as generateOutboxMessageId };
