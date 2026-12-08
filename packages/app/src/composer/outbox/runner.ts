/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * Sends the outbox's pending entries whenever their host is reachable: when the app starts, when
 * a host comes back online, when an entry becomes due, and again after `retryDelayMs` while an
 * attempt's outcome stays unknown. Per chat, one entry is in flight at a time, oldest first. It
 * also removes every entry whose canonical timeline row shows up, which proves delivery even when
 * the host's answer was lost.
 */
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import type { ComposerSendClient, MessageSubmissionWriter } from "@/composer/actions";
import {
  chatsWithDueEntries,
  deliveredIdsInTimeline,
  nextDueEntry,
  outboxChatKey,
  type OutboxEntry,
} from "./model";
import { sendOutboxEntry, settleOutboxAttempt } from "./delivery";
import {
  hydrateMessageOutbox,
  removeDeliveredOutboxEntries,
  updateOutboxEntry,
  useMessageOutboxStore,
} from "./store";

export const OUTBOX_RETRY_DELAY_MS = 15_000;

type TimelineItem = Parameters<typeof deliveredIdsInTimeline>[0][number];

export interface OutboxRunnerHost {
  /** The host's client while it is online, else null. */
  getOnlineClient: (serverId: string) => ComposerSendClient | null;
  /** Calls back whenever any host's connection changes. */
  subscribeConnections: (listener: () => void) => () => void;
  createSubmission: (serverId: string) => MessageSubmissionWriter;
  /** The chat's loaded timeline rows, as the arrays the app holds them in. */
  getTimelineItems: (
    serverId: string,
    agentId: string,
  ) => ReadonlyArray<readonly TimelineItem[] | undefined>;
  subscribeTimelines: (listener: () => void) => () => void;
  onProviderSwitchCommitted?: (
    entry: OutboxEntry,
    agent: AgentSnapshotPayload | undefined,
  ) => void | Promise<void>;
  onProviderSwitchQueued?: (entry: OutboxEntry) => void;
}

export interface OutboxRunnerOptions {
  retryDelayMs?: number;
  schedule?: (callback: () => void, delayMs: number) => unknown;
  cancel?: (handle: unknown) => void;
}

export interface OutboxRunner {
  stop: () => void;
  /** Resolves when no attempt is in flight; for tests. */
  idle: () => Promise<void>;
}

export function startMessageOutboxRunner(
  host: OutboxRunnerHost,
  options: OutboxRunnerOptions = {},
): OutboxRunner {
  const retryDelayMs = options.retryDelayMs ?? OUTBOX_RETRY_DELAY_MS;
  const schedule = options.schedule ?? ((callback, delayMs) => setTimeout(callback, delayMs));
  const cancel =
    options.cancel ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const inFlight = new Map<string, Promise<void>>();
  const retryTimers = new Map<string, { serverId: string; handle: unknown }>();
  const online = new Map<string, boolean>();
  /** The timeline arrays each chat was last scanned at, so an unchanged chat is not rescanned. */
  const scanned = new Map<string, ReadonlyArray<unknown>>();
  let stopped = false;

  function kick(): void {
    if (stopped || !useMessageOutboxStore.getState().hydrated) return;
    const entries = useMessageOutboxStore.getState().entries;
    for (const { serverId, agentId } of chatsWithDueEntries(entries)) {
      const key = outboxChatKey(serverId, agentId);
      if (inFlight.has(key) || retryTimers.has(key)) continue;
      const client = host.getOnlineClient(serverId);
      if (!client) continue;
      const entry = nextDueEntry(entries, serverId, agentId);
      if (!entry) continue;
      const attempt = send(entry, client).finally(() => {
        inFlight.delete(key);
        kick();
      });
      inFlight.set(key, attempt);
    }
  }

  async function send(entry: OutboxEntry, client: ComposerSendClient): Promise<void> {
    const sending = updateOutboxEntry(entry.messageId, (current) =>
      current.state === "pending" ? { ...current, state: "sending" } : current,
    );
    if (!sending || sending.state !== "sending") return;
    const outcome = await sendOutboxEntry(sending, {
      client,
      submission: host.createSubmission(sending.serverId),
      onProviderSwitchCommitted: (agent) => host.onProviderSwitchCommitted?.(sending, agent),
      onProviderSwitchQueued: () => host.onProviderSwitchQueued?.(sending),
    });
    settleOutboxAttempt(sending.messageId, outcome);
    if (outcome.kind === "unknown" && !stopped) {
      // Still unproven: if the host stays online, try again after a pause. A reconnect kicks
      // sooner, through the connection subscription.
      const key = outboxChatKey(sending.serverId, sending.agentId);
      if (host.getOnlineClient(sending.serverId)) {
        retryTimers.set(key, {
          serverId: sending.serverId,
          handle: schedule(() => {
            retryTimers.delete(key);
            kick();
          }, retryDelayMs),
        });
      }
    }
  }

  function clearRetryTimers(serverId?: string): void {
    for (const [key, timer] of retryTimers) {
      if (serverId !== undefined && timer.serverId !== serverId) continue;
      cancel(timer.handle);
      retryTimers.delete(key);
    }
  }

  /** A host that just came online gets its waiting entries at once, not after the pause. */
  function observeConnections(): void {
    const serverIds = new Set(
      Object.values(useMessageOutboxStore.getState().entries).map((entry) => entry.serverId),
    );
    for (const serverId of serverIds) {
      const isOnline = host.getOnlineClient(serverId) !== null;
      if (isOnline && online.get(serverId) === false) clearRetryTimers(serverId);
      online.set(serverId, isOnline);
    }
    kick();
  }

  function observeTimelines(): void {
    const entries = Object.values(useMessageOutboxStore.getState().entries);
    if (entries.length === 0) return;
    const byChat = new Map<string, { serverId: string; agentId: string; ids: Set<string> }>();
    for (const entry of entries) {
      const key = outboxChatKey(entry.serverId, entry.agentId);
      const chat = byChat.get(key) ?? {
        serverId: entry.serverId,
        agentId: entry.agentId,
        ids: new Set<string>(),
      };
      chat.ids.add(entry.messageId);
      byChat.set(key, chat);
    }
    const delivered: string[] = [];
    for (const [key, chat] of byChat) {
      const arrays = host.getTimelineItems(chat.serverId, chat.agentId);
      const previous = scanned.get(key);
      if (
        previous &&
        previous.length === arrays.length &&
        previous.every((array, index) => array === arrays[index])
      ) {
        continue;
      }
      scanned.set(key, arrays);
      for (const items of arrays) {
        if (items) delivered.push(...deliveredIdsInTimeline(items, chat.ids));
      }
    }
    for (const key of scanned.keys()) {
      if (!byChat.has(key)) scanned.delete(key);
    }
    if (delivered.length > 0) removeDeliveredOutboxEntries(delivered);
  }

  const unsubscribeConnections = host.subscribeConnections(observeConnections);
  const unsubscribeTimelines = host.subscribeTimelines(observeTimelines);
  const unsubscribeOutbox = useMessageOutboxStore.subscribe((state, previous) => {
    if (state.entries === previous.entries && state.hydrated === previous.hydrated) return;
    // A new entry may already be in the loaded timeline; rescan its chat.
    for (const entry of Object.values(state.entries)) {
      if (!(entry.messageId in previous.entries)) {
        scanned.delete(outboxChatKey(entry.serverId, entry.agentId));
      }
    }
    kick();
  });
  void (async () => {
    await hydrateMessageOutbox();
    observeTimelines();
    observeConnections();
  })();

  return {
    stop: () => {
      stopped = true;
      clearRetryTimers();
      unsubscribeConnections();
      unsubscribeTimelines();
      unsubscribeOutbox();
    },
    idle: async () => {
      while (inFlight.size > 0) {
        await Promise.all(inFlight.values());
      }
    },
  };
}
