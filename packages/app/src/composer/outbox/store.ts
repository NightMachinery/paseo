/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * The outbox's entries, in memory and on the device. Each entry is its own AsyncStorage key, so
 * two windows sharing the storage never overwrite each other's entries and no single value grows
 * with the number of waiting messages. A new entry's write is awaited before the composer clears;
 * later changes are written in order behind it.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { AgentAttachmentSchema, UploadedFileAttachmentSchema } from "@getpaseo/protocol/messages";
import type { StagedProviderSwitch } from "@/composer/provider-switch";
import { AttachmentMetadataSchema } from "@/stores/draft-store/state";
import {
  outboxAttachmentIds,
  restoreEntry,
  type OutboxEntry,
  type OutboxWirePayload,
} from "./model";

export const OUTBOX_KEY_PREFIX = "paseo-message-outbox:";

/**
 * Attachments larger than this, serialized, are kept in memory only. Android's AsyncStorage
 * cannot read back a value much over 2 MB; the text is always saved.
 */
export const OUTBOX_MAX_SAVED_ATTACHMENT_BYTES = 1_000_000;

const ProviderSwitchSchema = z.object({
  provider: z.string(),
  model: z.string().nullable(),
  thinkingOptionId: z.string().nullable(),
  modeId: z.string().nullable(),
  providerOptions: z.record(z.string(), z.unknown()),
});

const OutboxEntrySchema = z.object({
  serverId: z.string(),
  agentId: z.string(),
  messageId: z.string(),
  text: z.string(),
  wire: z.object({
    images: z.array(AttachmentMetadataSchema),
    attachments: z.array(AgentAttachmentSchema),
  }),
  uploadedImages: z.array(UploadedFileAttachmentSchema).optional(),
  attachmentsNotSaved: z.boolean().optional(),
  mode: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("send"),
      activeTurnBehavior: z.enum(["steer", "interrupt"]).optional(),
    }),
    z.object({ kind: z.literal("queue") }),
  ]),
  providerSwitch: ProviderSwitchSchema.optional(),
  createdAt: z.number(),
  state: z.enum(["sending", "pending", "failed"]),
  failure: z.enum(["rejected", "uncertain", "attachments_not_saved"]).optional(),
  error: z.string().optional(),
});

interface MessageOutboxState {
  /** Keyed by message id. */
  entries: Record<string, OutboxEntry>;
  hydrated: boolean;
}

export const useMessageOutboxStore = create<MessageOutboxState>()(() => ({
  entries: {},
  hydrated: false,
}));

function storageKey(messageId: string): string {
  return `${OUTBOX_KEY_PREFIX}${messageId}`;
}

/** The entry as it is saved: attachments too large to save stay out of it. */
function toSaved(entry: OutboxEntry): OutboxEntry {
  if (entry.attachmentsNotSaved) {
    return { ...entry, wire: { images: [], attachments: [] }, uploadedImages: undefined };
  }
  return entry;
}

/** Writes for one key run in call order, so a removal never lands before an earlier write. */
const writeTails = new Map<string, Promise<void>>();

function enqueueWrite(messageId: string, write: () => Promise<void>): Promise<void> {
  const key = storageKey(messageId);
  const previous = writeTails.get(key);
  // With nothing ahead, the write is issued now, before the caller's next step: AsyncStorage runs
  // writes in the order they are issued, so a draft cleared after this cannot land first.
  const next = previous ? previous.catch(() => undefined).then(write) : issueNow(write);
  writeTails.set(key, next);
  void next
    .finally(() => {
      if (writeTails.get(key) === next) writeTails.delete(key);
    })
    .catch(() => undefined);
  return next;
}

function issueNow(write: () => Promise<void>): Promise<void> {
  try {
    return write();
  } catch (error) {
    return Promise.reject(error);
  }
}

function persist(entry: OutboxEntry): Promise<void> {
  const saved = JSON.stringify(toSaved(entry));
  return enqueueWrite(entry.messageId, () =>
    AsyncStorage.setItem(storageKey(entry.messageId), saved),
  );
}

function persistQuietly(entry: OutboxEntry): void {
  persist(entry).catch((error) => {
    console.warn("[MessageOutbox] Failed to save an outbox entry", error);
  });
}

function setEntry(entry: OutboxEntry): void {
  useMessageOutboxStore.setState((state) => ({
    entries: { ...state.entries, [entry.messageId]: entry },
  }));
}

function deleteEntry(messageId: string): void {
  useMessageOutboxStore.setState((state) => {
    if (!(messageId in state.entries)) return state;
    const { [messageId]: _removed, ...entries } = state.entries;
    return { entries };
  });
}

/** Marks attachments too large to save, so they stay in memory only. */
export function withAttachmentSaveLimit(entry: OutboxEntry): OutboxEntry {
  const size = JSON.stringify({ wire: entry.wire, uploadedImages: entry.uploadedImages }).length;
  return size > OUTBOX_MAX_SAVED_ATTACHMENT_BYTES ? { ...entry, attachmentsNotSaved: true } : entry;
}

/**
 * Adds an entry and issues its write at once; the result resolves once it is on the device.
 * It resolves false, leaving no entry, when it could not be saved: the caller then keeps the
 * message itself.
 */
export function recordOutboxEntry(entry: OutboxEntry): Promise<boolean> {
  const limited = withAttachmentSaveLimit(entry);
  setEntry(limited);
  return persist(limited).then(
    () => true,
    (error: unknown) => {
      console.warn("[MessageOutbox] Failed to save a sent message", error);
      deleteEntry(limited.messageId);
      return false;
    },
  );
}

export function getOutboxEntry(messageId: string): OutboxEntry | undefined {
  return useMessageOutboxStore.getState().entries[messageId];
}

/** Applies `update` to the entry, saving the result; `null` removes it. */
export function updateOutboxEntry(
  messageId: string,
  update: (entry: OutboxEntry) => OutboxEntry | null,
): OutboxEntry | null {
  const current = getOutboxEntry(messageId);
  if (!current) return null;
  const next = update(current);
  if (next === current) return current;
  if (next === null) {
    removeOutboxEntry(messageId);
    return null;
  }
  if (next.messageId !== messageId) {
    removeOutboxEntry(messageId);
  }
  const limited = withAttachmentSaveLimit(next);
  setEntry(limited);
  persistQuietly(limited);
  return limited;
}

export function removeOutboxEntry(messageId: string): void {
  if (!getOutboxEntry(messageId)) return;
  deleteEntry(messageId);
  enqueueWrite(messageId, () => AsyncStorage.removeItem(storageKey(messageId))).catch((error) => {
    console.warn("[MessageOutbox] Failed to remove a delivered message", error);
  });
}

/** Removes the entries the host has proven delivered. */
export function removeDeliveredOutboxEntries(messageIds: Iterable<string>): void {
  for (const messageId of messageIds) removeOutboxEntry(messageId);
}

export function setOutboxUploadedImages(
  messageId: string,
  uploadedImages: OutboxEntry["uploadedImages"],
): void {
  updateOutboxEntry(messageId, (entry) => ({ ...entry, uploadedImages }));
}

let hydration: Promise<void> | null = null;

/** Loads the saved entries once. Entries added before it finishes are kept as they are. */
export function hydrateMessageOutbox(): Promise<void> {
  hydration ??= (async () => {
    const restored: Record<string, OutboxEntry> = {};
    const changedOnRestore = new Set<string>();
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter((key) =>
        key.startsWith(OUTBOX_KEY_PREFIX),
      );
      const values = keys.length > 0 ? await AsyncStorage.multiGet(keys) : [];
      for (const [key, raw] of values) {
        const entry = parseSavedEntry(raw);
        if (!entry || storageKey(entry.messageId) !== key) {
          console.warn("[MessageOutbox] Ignoring an unreadable outbox entry", { key });
          continue;
        }
        const next = restoreEntry(entry);
        restored[entry.messageId] = next;
        if (next !== entry) changedOnRestore.add(entry.messageId);
      }
    } catch (error) {
      console.warn("[MessageOutbox] Failed to load the outbox", error);
    }
    useMessageOutboxStore.setState((state) => ({
      entries: { ...restored, ...state.entries },
      hydrated: true,
    }));
    for (const messageId of changedOnRestore) {
      const entry = restored[messageId]!;
      // Save what restoring changed (an attempt that died with the app, lost attachments).
      if (getOutboxEntry(messageId) === entry) persistQuietly(entry);
    }
  })();
  return hydration;
}

function parseSavedEntry(raw: string | null): OutboxEntry | null {
  if (!raw) return null;
  try {
    const parsed = OutboxEntrySchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const { providerSwitch, ...entry } = parsed.data;
    return {
      ...entry,
      wire: entry.wire as OutboxWirePayload,
      ...(providerSwitch ? { providerSwitch: providerSwitch as StagedProviderSwitch } : {}),
    } as OutboxEntry;
  } catch {
    return null;
  }
}

/** Image ids the outbox still needs, once its saved entries are loaded. */
export async function collectOutboxAttachmentIds(): Promise<string[]> {
  await hydrateMessageOutbox();
  return outboxAttachmentIds(useMessageOutboxStore.getState().entries);
}

/** Test seam: forget every entry and the finished hydration. */
export function resetMessageOutboxForTests(): void {
  hydration = null;
  writeTails.clear();
  useMessageOutboxStore.setState({ entries: {}, hydrated: false });
}
