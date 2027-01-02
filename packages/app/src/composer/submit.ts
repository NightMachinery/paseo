import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import { i18n } from "@/i18n/i18next";
import { isDaemonConnectionLostError } from "@/utils/daemon-connection-error";

export type AgentInputSubmitResult = "noop" | "queued" | "submitted" | "failed";

function collectManagedAttachmentIds(attachments: readonly unknown[]): string[] {
  const ids: string[] = [];
  for (const attachment of attachments) {
    if (typeof attachment !== "object" || attachment === null || !("kind" in attachment)) {
      continue;
    }
    if (
      attachment.kind === "image" &&
      "metadata" in attachment &&
      typeof attachment.metadata === "object" &&
      attachment.metadata !== null &&
      "id" in attachment.metadata &&
      typeof attachment.metadata.id === "string"
    ) {
      ids.push(attachment.metadata.id);
      continue;
    }
    if (
      attachment.kind === "browser_element" &&
      "attachment" in attachment &&
      typeof attachment.attachment === "object" &&
      attachment.attachment !== null &&
      "screenshot" in attachment.attachment &&
      typeof attachment.attachment.screenshot === "object" &&
      attachment.attachment.screenshot !== null &&
      "id" in attachment.attachment.screenshot &&
      typeof attachment.attachment.screenshot.id === "string"
    ) {
      ids.push(attachment.attachment.screenshot.id);
    }
  }
  return ids;
}

/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md. A ticket for a message the outbox saved before
 * the composer cleared. From then on the outbox owns the message: it shows it in the chat until
 * the host proves delivery, and sends it again when that is still unproven.
 */
export interface AgentInputOutboxTicket {
  messageId: string;
  /** An earlier message of this chat is still waiting; the outbox sends this one after it. */
  deferred: boolean;
  /**
   * The write was issued before the composer clears and lands first; this resolves once it is
   * on the device, false when it could not be saved (the composer then keeps the message itself).
   */
  saved: Promise<boolean>;
  /**
   * Reports how the composer's own send ended; no error means the host accepted it. Returns
   * "released" when the host refused the message: the outbox lets it go and the composer takes
   * it back, as an Edit would. Otherwise the outbox keeps it.
   */
  settle: (error?: unknown) => "kept" | "released";
}

export interface AgentInputOutbox<TAttachment> {
  /** Saves the message, synchronously in memory; null when the outbox cannot take it. */
  record: (input: {
    message: string;
    attachments: TAttachment[];
    queue: boolean;
  }) => AgentInputOutboxTicket | null;
}

export interface AgentInputSubmitActionInput<TAttachment> {
  message: string;
  attachments: TAttachment[];
  hasExternalContent?: boolean;
  allowEmptySubmit?: boolean;
  submitBehavior?: "clear" | "preserve-and-lock";
  forceSend?: boolean;
  isAgentRunning: boolean;
  canSubmit: boolean;
  /** Resolves once the host has the message in its queue. */
  queueMessage: (input: {
    message: string;
    attachments: TAttachment[];
    messageId?: string;
  }) => Promise<void>;
  submitMessage: (input: {
    message: string;
    attachments: TAttachment[];
    messageId?: string;
  }) => Promise<void>;
  outbox?: AgentInputOutbox<TAttachment>;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  setUserInput: (text: string) => void;
  setAttachments: (attachments: TAttachment[]) => void;
  /** What the composer holds now; a failed send is put back after it rather than over it. */
  getUserInput?: () => string;
  getAttachments?: () => TAttachment[];
  getDraftRevision: () => number;
  setSendError: (message: string | null) => void;
  setIsProcessing: (isProcessing: boolean) => void;
  onSubmitError?: (error: unknown) => void;
  failedToSendMessage?: string;
}

function isEmptySubmit<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  trimmedMessage: string,
): boolean {
  return (
    !trimmedMessage &&
    input.attachments.length === 0 &&
    !input.hasExternalContent &&
    !input.allowEmptySubmit
  );
}

export async function submitAgentInput<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
): Promise<AgentInputSubmitResult> {
  const trimmedMessage = input.message.trim();
  const attachments = input.attachments;
  const shouldClearOnSubmit = input.submitBehavior !== "preserve-and-lock";

  if (isEmptySubmit(input, trimmedMessage) || !input.canSubmit) {
    return "noop";
  }

  const shouldQueue = input.isAgentRunning && !input.forceSend;

  // Retain local attachment files before clearing the draft so scheduled GC cannot
  // delete them while delivery is in flight (especially queued sends that add no
  // timeline row) or before a failed send restores them to the composer.
  const releaseAttachments = collectManagedAttachmentIds(attachments).map((id) =>
    retainAttachmentForGarbageCollection(id),
  );

  try {
    // YPaseo fork: see docs/ypaseo-message-outbox.md. The outbox saves the message before the
    // composer clears, so no crash or failed send can lose it. A composer that keeps its text
    // while sending ("preserve-and-lock") restores its own failures, so it needs none.
    let ticket = shouldClearOnSubmit
      ? recordInOutbox(input, trimmedMessage, attachments, shouldQueue)
      : null;
    const originalRevision = input.getDraftRevision();
    input.setSendError(null);
    input.setIsProcessing(true);
    if (ticket && !(await ticket.saved)) ticket = null;
    const cleared = shouldClearOnSubmit && input.getDraftRevision() === originalRevision;
    if (cleared) {
      input.setUserInput("");
      input.setAttachments([]);
    }
    const sending: SendingMessage<TAttachment> = {
      message: trimmedMessage,
      attachments,
      shouldQueue,
      shouldClearOnSubmit,
      submittedRevision: cleared ? input.getDraftRevision() : originalRevision,
      cleared,
      ticket,
    };
    if (ticket?.deferred) {
      // An earlier message of this chat is still waiting; the outbox sends this one after it.
      return finishSent(input, sending);
    }
    return await deliverMessage(input, sending);
  } finally {
    for (const release of releaseAttachments) {
      release();
    }
  }
}

interface SendingMessage<TAttachment> {
  message: string;
  attachments: TAttachment[];
  shouldQueue: boolean;
  shouldClearOnSubmit: boolean;
  submittedRevision: number | null;
  cleared: boolean;
  ticket: AgentInputOutboxTicket | null;
}

/** The message left the composer: clears the draft unless the user has typed since. */
function finishSent<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  sending: SendingMessage<TAttachment>,
): AgentInputSubmitResult {
  if (!sending.shouldClearOnSubmit || input.getDraftRevision() === sending.submittedRevision) {
    input.clearDraft("sent");
  }
  input.setIsProcessing(false);
  return sending.shouldQueue ? "queued" : "submitted";
}

async function deliverMessage<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  sending: SendingMessage<TAttachment>,
): Promise<AgentInputSubmitResult> {
  const { ticket } = sending;
  try {
    const deliver = sending.shouldQueue ? input.queueMessage : input.submitMessage;
    await deliver({
      message: sending.message,
      attachments: sending.attachments,
      ...(ticket ? { messageId: ticket.messageId } : {}),
    });
    ticket?.settle();
    return finishSent(input, sending);
  } catch (error) {
    input.onSubmitError?.(error);
    if (ticket?.settle(error) === "kept") {
      // The outbox shows the message in the chat, waiting or failed, with its own actions.
      return finishSent(input, sending);
    }
    if (sending.cleared) {
      restoreFailedMessage(input, {
        message: sending.message,
        attachments: sending.attachments,
        typedMeanwhile: input.getDraftRevision() !== sending.submittedRevision,
      });
    }
    if (!(error instanceof SubmitErrorShownByCaller)) {
      input.setSendError(describeSendError(error, input.failedToSendMessage));
    }
    input.setIsProcessing(false);
    return "failed";
  }
}

function recordInOutbox<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  message: string,
  attachments: TAttachment[],
  queue: boolean,
): AgentInputOutboxTicket | null {
  if (!input.outbox) return null;
  try {
    return input.outbox.record({ message, attachments, queue });
  } catch (error) {
    console.warn("[AgentInput] The outbox could not save the message", error);
    return null;
  }
}

/**
 * Puts a message that never reached the outbox back into the composer. Whatever the user typed
 * or attached since stays; the message goes after it.
 */
function restoreFailedMessage<TAttachment>(
  input: AgentInputSubmitActionInput<TAttachment>,
  failed: { message: string; attachments: TAttachment[]; typedMeanwhile: boolean },
): void {
  if (!failed.typedMeanwhile) {
    input.setUserInput(failed.message);
    input.setAttachments(failed.attachments);
    return;
  }
  // Without a way to read what the composer holds, leave it alone rather than overwrite it.
  if (!input.getUserInput || !input.getAttachments) return;
  input.setUserInput(appendComposerText(input.getUserInput(), failed.message));
  input.setAttachments([...input.getAttachments(), ...failed.attachments]);
}

/** `addition` after `current`, a blank line between them when both have text. */
export function appendComposerText(current: string, addition: string): string {
  if (!current.trim()) return addition;
  if (!addition) return current;
  return `${current.replace(/\s+$/, "")}\n\n${addition}`;
}

/**
 * A rejection whose message the caller already shows through the composer's `error` prop. The
 * composer restores the draft and keeps no copy of the message.
 */
export class SubmitErrorShownByCaller extends Error {}

function describeSendError(error: unknown, fallback?: string): string {
  if (isDaemonConnectionLostError(error)) {
    return i18n.t("composer.errors.sendConnectionLost");
  }
  return error instanceof Error
    ? error.message
    : (fallback ?? i18n.t("composer.errors.failedToSend"));
}
