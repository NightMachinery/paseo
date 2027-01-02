/**
 * YPaseo fork: see docs/ypaseo-message-outbox.md.
 *
 * The chat's messages the host has not confirmed, shown at the end of the chat where the user's
 * message would be. A message being sent right now already shows as the composer's own sending
 * row (or in the queue track), so only waiting and failed messages are listed here.
 */
import { useCallback, useMemo, type ReactElement } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { StyleSheet } from "react-native-unistyles";
import { useShallow } from "zustand/shallow";
import { Button } from "@/components/ui/button";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import {
  canActOnOutboxEntry,
  canRetryOutboxEntry,
  discardOutboxEntry,
  editOutboxEntry,
  retryOutboxEntry,
} from "./actions";
import { chatEntries, type OutboxEntry } from "./model";
import { useMessageOutboxStore } from "./store";

const KEY = "ypaseo.outbox";
const EMPTY: readonly OutboxEntry[] = [];

/** The chat's waiting and failed messages, oldest first. */
export function useVisibleOutboxEntries(
  serverId: string,
  agentId: string,
  isReadOnly = false,
): readonly OutboxEntry[] {
  return useMessageOutboxStore(
    useShallow((state) =>
      serverId && !isReadOnly
        ? chatEntries(state.entries, serverId, agentId).filter((entry) => entry.state !== "sending")
        : EMPTY,
    ),
  );
}

export function outboxStatusText(t: TFunction, entry: OutboxEntry, isConnected: boolean): string {
  if (entry.state === "failed") {
    if (entry.failure === "attachments_not_saved") {
      return t(`${KEY}.attachmentsNotSaved`, {
        defaultValue:
          "Not sent: its attachments were too large to keep while the app was closed. Edit to add them again.",
      });
    }
    if (entry.failure === "uncertain") {
      return t(`${KEY}.uncertain`, {
        defaultValue:
          "The host cannot tell whether this was delivered. Retry sends it again as a new message.",
      });
    }
    return entry.error
      ? t(`${KEY}.failedWithReason`, { defaultValue: "Not sent: {{reason}}", reason: entry.error })
      : t(`${KEY}.failed`, { defaultValue: "Not sent" });
  }
  return isConnected
    ? t(`${KEY}.unconfirmed`, { defaultValue: "Not confirmed by the host yet; sending again" })
    : t(`${KEY}.waiting`, { defaultValue: "Waiting for connection" });
}

export function OutboxChatRows({
  serverId,
  entries,
}: {
  serverId: string;
  entries: readonly OutboxEntry[];
}): ReactElement | null {
  const isConnected = useHostRuntimeIsConnected(serverId);
  if (entries.length === 0) return null;
  return (
    <View style={styles.list} testID="outbox-rows">
      {entries.map((entry) => (
        <OutboxChatRow key={entry.messageId} entry={entry} isConnected={isConnected} />
      ))}
    </View>
  );
}

function OutboxChatRow({
  entry,
  isConnected,
}: {
  entry: OutboxEntry;
  isConnected: boolean;
}): ReactElement {
  const { t } = useTranslation();
  const { messageId } = entry;
  const status = useMemo(() => outboxStatusText(t, entry, isConnected), [entry, isConnected, t]);
  const attachmentCount = entry.wire.images.length + entry.wire.attachments.length;
  const handleRetry = useCallback(() => retryOutboxEntry(messageId), [messageId]);
  const handleEdit = useCallback(() => {
    editOutboxEntry(messageId);
  }, [messageId]);
  const handleDiscard = useCallback(() => discardOutboxEntry(messageId), [messageId]);
  const actionable = canActOnOutboxEntry(entry);
  const failed = entry.state === "failed";

  return (
    <View
      style={[styles.row, failed ? styles.rowFailed : null]}
      testID={`outbox-row-${entry.state}`}
      accessibilityLabel={status}
    >
      <Text style={styles.text} numberOfLines={6}>
        {entry.text}
      </Text>
      {attachmentCount > 0 ? (
        <Text style={styles.meta}>
          {t(`${KEY}.attachments`, {
            defaultValue: "{{count}} attachment(s)",
            count: attachmentCount,
          })}
        </Text>
      ) : null}
      <Text style={[styles.meta, failed ? styles.metaFailed : null]}>{status}</Text>
      {actionable ? (
        <View style={styles.actions}>
          {canRetryOutboxEntry(entry) ? (
            <Button variant="secondary" size="sm" onPress={handleRetry} testID="outbox-retry">
              {t(`${KEY}.retry`, { defaultValue: "Retry" })}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onPress={handleEdit} testID="outbox-edit">
            {t(`${KEY}.edit`, { defaultValue: "Edit" })}
          </Button>
          <Button variant="ghost" size="sm" onPress={handleDiscard} testID="outbox-discard">
            {t(`${KEY}.discard`, { defaultValue: "Discard" })}
          </Button>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: {
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    alignItems: "flex-end",
  },
  row: {
    maxWidth: "85%",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderStyle: "dashed",
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  rowFailed: {
    borderStyle: "solid",
    borderColor: theme.colors.destructive,
  },
  text: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  meta: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  metaFailed: {
    color: theme.colors.destructive,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: theme.spacing[1],
  },
}));
