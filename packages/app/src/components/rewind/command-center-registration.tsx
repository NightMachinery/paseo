import { saidInMessage } from "@getpaseo/protocol/ypaseo/voice-text"; // YPaseo fork: see YPASEO.md (voice messages)
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import { useWithWords } from "@/ypaseo/voice-message/late-words"; // YPaseo fork: see YPASEO.md (voice messages)
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import Undo2 from "lucide-react-native/icons/undo-2";
import type { AgentCapabilityFlags } from "@getpaseo/protocol/agent-types";
import type { CommandCenterContribution } from "@/command-center/contributions";
import { getCommandCenterIcon } from "@/command-center/icon";
import { useCommandCenterActions } from "@/command-center/provider";
import { useToast } from "@/contexts/toast-context";
import type { AgentScreenReadySyncState } from "@/hooks/use-agent-screen-state-machine";
import {
  selectAgentTimelineState,
  selectHasActiveMessageSubmission,
  useSessionStore,
} from "@/stores/session-store";
import { useUndoRewind } from "@/ypaseo/undo-rewind"; // YPaseo fork: see YPASEO.md
import { useRewindAgentMutation } from "./use-rewind-agent-mutation";
import {
  isPromptInActiveSegment,
  isRewindableMessage,
  useRewindMenuItems,
} from "./use-rewind-capabilities";

const NO_ATTACHMENTS: AgentAttachment[] = [];

export function RewindCommandCenterRegistration({
  serverId,
  agentId,
  capabilities,
  timelineSync,
  enabled,
}: {
  serverId: string;
  agentId: string;
  capabilities: AgentCapabilityFlags | null | undefined;
  timelineSync: AgentScreenReadySyncState | null;
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const canSelectLatestMessage = enabled && timelineSync?.status === "idle";
  const client = useSessionStore((state) => state.sessions[serverId]?.client);
  const message = useSessionStore((state) => {
    const session = state.sessions[serverId];
    if (!canSelectLatestMessage || !session || selectHasActiveMessageSubmission(session, agentId)) {
      return undefined;
    }
    const timeline = selectAgentTimelineState(session, agentId);
    if (timeline.status !== "synced" || timeline.newer === "available") {
      return undefined;
    }
    const candidate =
      session.agentStreamHead.get(agentId)?.findLast((item) => item.kind === "user_message") ??
      timeline.items.findLast((item) => item.kind === "user_message");
    if (
      !candidate ||
      !isPromptInActiveSegment(candidate.timelineCursor, timeline.range?.activeSegmentStartSeq)
    ) {
      return undefined;
    }
    return candidate;
  });
  const { rewindAgent, isPending } = useRewindAgentMutation({
    serverId,
    agentId,
    client,
    messageId: message?.messageId,
    images: message?.images,
    attachments: message?.attachments,
  });
  const items = useRewindMenuItems(capabilities);
  // YPaseo fork: see YPASEO.md
  const { supported, undo } = useUndoRewind({ agentId, serverId });
  const attachments = useWithWords(client, message?.attachments ?? NO_ATTACHMENTS); // YPaseo fork: see YPASEO.md (voice messages)
  const actions = useMemo<CommandCenterContribution[]>(() => {
    const restore: CommandCenterContribution[] = supported
      ? [
          {
            id: "undo-rewind",
            group: "rewind",
            groupRank: 1.5,
            rank: -1,
            visibility: "query",
            presentation: {
              kind: "action",
              title: t("rewind.undo"),
              subtitle: t("rewind.undoHint"),
              icon: getCommandCenterIcon(Undo2),
            },
            keywords: ["undo rewind", "restore conversation"],
            run: () => undo(),
          },
        ]
      : [];
    if (
      !message ||
      !isRewindableMessage(
        message.messageId,
        saidInMessage(message.text, attachments).trim().length > 0,
      )
    )
      return restore;
    const conversationHint = supported ? t("rewind.tooltip") : t("rewind.warning");
    return restore.concat(
      items.map(
        (item, rank): CommandCenterContribution => ({
          id: `rewind:${item.mode}`,
          group: "rewind",
          groupRank: 1.5,
          rank,
          visibility: "query",
          keywords: ["rewind last turn", ...(item.mode === "files" ? [] : ["rewind chat"])],
          presentation: {
            kind: "action",
            title: item.label,
            subtitle: item.mode === "conversation" ? conversationHint : t("rewind.filesWarning"),
            icon: getCommandCenterIcon(Undo2),
          },
          run: async () => {
            const dismiss = toast.show(`${item.label}…`, { durationMs: null });
            try {
              await rewindAgent({
                mode: item.mode,
                rewoundText: message.text,
              });
            } catch {
              // The mutation reports the failure through the app toast.
            } finally {
              dismiss();
            }
          },
        }),
      ),
    );
  }, [attachments, items, message, rewindAgent, t, toast, supported, undo]);

  useCommandCenterActions({
    sourceId: `rewind:${serverId}:${agentId}`,
    enabled: canSelectLatestMessage && Boolean(client) && !isPending,
    actions,
  });
  return null;
}
