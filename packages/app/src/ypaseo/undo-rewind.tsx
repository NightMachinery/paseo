import { useCallback, useEffect } from "react";
import { useHostQuery } from "@/data/host-query";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Undo2 from "lucide-react-native/icons/undo-2";
import { Button } from "@/components/ui/button";
import { useRewindComposerRestore } from "@/components/rewind/composer-restore";
import { useToast } from "@/contexts/toast-context";
import { useSessionStore } from "@/stores/session-store";
import { useHostFeature } from "@/runtime/host-features";
import { confirmDialog } from "@/utils/confirm-dialog";
import { rewindSummary, showUndo, type Preview } from "./rewind";

interface Target {
  agentId: string;
  serverId: string;
}

export function useUndoRewind({ agentId, serverId }: Target) {
  const client = useSessionStore((state) => state.sessions[serverId]?.client);
  const supported = useHostFeature(serverId, "rewindUndo");
  const toast = useToast();
  const { t } = useTranslation();
  const composer = useRewindComposerRestore();
  const { mutateAsync, isPending } = useMutation({
    mutationFn: async (inline?: Preview) => {
      if (!client) throw new Error(t("common.errors.daemonClientUnavailable"));
      const preview = inline ?? (await client.previewRewind(agentId));
      if (!inline) {
        const message = [
          rewindSummary(t, preview, true),
          t("rewind.stopped"),
          preview.later ? t("rewind.later", { count: preview.later }) : "",
        ]
          .filter(Boolean)
          .join(" ");
        if (
          !(await (composer?.confirm ?? confirmDialog)({
            title: t("rewind.undoQuestion"),
            message,
            confirmLabel: t("rewind.undo"),
          }))
        )
          return;
      }
      const text = await client.undoRewind(agentId, preview.token);
      composer?.completeUndo(text);
    },
    onError: (error) => toast.error(error.message),
  });
  const undo = useCallback(
    async (inline?: Preview) => {
      if (!isPending) await mutateAsync(inline).catch(() => undefined);
    },
    [isPending, mutateAsync],
  );
  return { client, supported, undo, isPending };
}

export function UndoRewindRow({ enabled, ...target }: Target & { enabled: boolean }) {
  if (!enabled) return null;
  return <UndoRow {...target} />;
}
function UndoRow(target: Target) {
  const { t } = useTranslation();
  const { agentId, serverId } = target;
  const { client, supported, undo, isPending } = useUndoRewind(target);
  const { data, refetch, isFetching, isError } = useHostQuery({
    serverId,
    dataShape: "value",
    staleTimeMs: 0,
    queryKey: ["undo-rewind", serverId, agentId],
    enabled: supported && !!client,
    retry: false,
    read: (host) => host.previewRewind(agentId),
  });
  useEffect(() => {
    if (!supported || !client) return;
    return client.subscribeRawMessages((msg) => {
      if (
        (msg.type === "agent.timeline.rewind" ||
          msg.type === "agent.timeline.replacement" ||
          (showUndo(data) &&
            msg.type === "agent_stream" &&
            msg.payload.event.type === "timeline" &&
            msg.payload.event.item.type === "user_message")) &&
        msg.payload.agentId === agentId
      )
        void refetch();
    });
  }, [client, supported, agentId, refetch, data]);
  const handlePress = useCallback(() => void undo(data), [undo, data]);
  if (!supported || isError || isFetching || !showUndo(data)) return null;
  return (
    <Button
      testID="undo-rewind"
      variant="ghost"
      leftIcon={Undo2}
      loading={isPending}
      onPress={handlePress}
    >
      {t("rewind.undo")}
    </Button>
  );
}
