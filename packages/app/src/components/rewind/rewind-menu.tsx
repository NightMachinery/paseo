import { memo, useCallback, useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { FileText, Layers, MessageSquare, Undo2 } from "lucide-react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type RewindMode, useRewindMenuItems } from "./use-rewind-capabilities";
import type { AgentCapabilityFlags } from "@getpaseo/protocol/agent-types";

// YPaseo fork: see YPASEO.md
import { useFetchQuery } from "@/data/query";
import { RewindKeep } from "@/ypaseo/rewind-keep";
import { rewindSummary, type Preview } from "@/ypaseo/rewind";
import { useHostFeature } from "@/runtime/host-features";
import { useSessionStore } from "@/stores/session-store";

interface RewindMenuProps {
  serverId?: string;
  agentId?: string;
  messageId?: string;
  capabilities: AgentCapabilityFlags;
  rewoundText: string;
  onRewind: (input: {
    mode: RewindMode;
    rewoundText: string;
    preview?: Preview | null;
    keepMessages?: boolean; // YPaseo fork: see YPASEO.md
  }) => Promise<void> | void;
  isPending?: boolean;
  testID?: string;
}

function getIcon(mode: RewindMode, color: string): ReactElement {
  switch (mode) {
    case "conversation":
      return <MessageSquare size={16} color={color} />;
    case "files":
      return <FileText size={16} color={color} />;
    case "both":
      return <Layers size={16} color={color} />;
  }
}

export const RewindMenu = memo(function RewindMenu({
  serverId,
  agentId,
  messageId, // YPaseo fork: see YPASEO.md
  capabilities,
  rewoundText,
  onRewind,
  isPending: isPendingProp = false,
  testID = "rewind-menu",
}: RewindMenuProps) {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  const items = useRewindMenuItems(capabilities);
  const [isOpen, setIsOpen] = useState(false);
  const [pendingMode, setPendingMode] = useState<RewindMode | null>(null);
  // YPaseo fork: see YPASEO.md
  const [keepMessages, setKeepMessages] = useState(true);
  const supportsKeep = useHostFeature(serverId, "rewindKeep");
  const supports = useHostFeature(serverId, "rewindUndo") && items.some((i) => i.mode !== "files");
  const { data, isFetching, isError } = useFetchQuery({
    dataShape: "value",
    staleTimeMs: 0,
    queryKey: ["rewind-preview", serverId, agentId, messageId],
    enabled: isOpen && supports,
    retry: false,
    queryFn: async () => {
      const client = serverId ? useSessionStore.getState().sessions[serverId]?.client : null;
      if (!client || !agentId || !messageId)
        throw new Error(t("common.errors.daemonClientUnavailable"));
      return client.previewRewind(agentId, messageId);
    },
  });
  const preview = isError ? null : data;
  let warning = t("rewind.warning");
  if (isFetching) warning = t("rewind.checking");
  else if (!preview) warning = t("rewind.unavailable");
  else if (preview.undoable) warning = t("rewind.reversible");
  const isLocked = isPendingProp || pendingMode !== null || isFetching;

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next && pendingMode !== null) return;
      if (next) setKeepMessages(true); // YPaseo fork: see YPASEO.md
      setIsOpen(next);
    },
    [pendingMode],
  );

  const handleSelect = useCallback(
    (mode: RewindMode) => async () => {
      if (isLocked) return;
      if (mode !== "files" && supports && (!preview || preview.earlier)) setIsOpen(false);
      setPendingMode(mode);
      try {
        await onRewind({
          mode,
          rewoundText,
          preview,
          ...(mode !== "files" && supportsKeep ? { keepMessages } : {}),
        }); // YPaseo fork: see YPASEO.md
      } catch {
        // useRewindAgentMutation owns the toast; the menu only owns flow state.
      } finally {
        setPendingMode(null);
        setIsOpen(false);
      }
    },
    [isLocked, onRewind, rewoundText, preview, supports, supportsKeep, keepMessages],
  );

  const triggerStyle = useCallback(
    () => [styles.trigger, isLocked ? styles.triggerDisabled : null],
    [isLocked],
  );

  const tooltipContent = useMemo(
    () => (
      <TooltipContent side="top" align="center" offset={8}>
        <Text style={styles.tooltipText}>{t("rewind.tooltip")}</Text>
      </TooltipContent>
    ),
    [t],
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <DropdownMenu open={isOpen} onOpenChange={handleOpenChange}>
      <Tooltip delayDuration={250} enabledOnDesktop enabledOnMobile={false}>
        <TooltipTrigger asChild>
          <View style={styles.triggerSlot} collapsable={false}>
            <DropdownMenuTrigger
              accessibilityLabel={t("rewind.tooltip")}
              accessibilityRole="button"
              disabled={isLocked}
              style={triggerStyle}
              testID={`${testID}-trigger`}
            >
              {({ hovered, open }) => (
                <Undo2
                  size={16}
                  color={hovered || open ? theme.colors.foreground : theme.colors.foregroundMuted}
                />
              )}
            </DropdownMenuTrigger>
          </View>
        </TooltipTrigger>
        {tooltipContent}
      </Tooltip>
      <DropdownMenuContent align="end" minWidth={220} side="bottom" testID={`${testID}-content`}>
        <View style={styles.warningHeader}>
          {/* YPaseo fork: see YPASEO.md */}
          {supports ? (
            <View style={styles.summary}>
              <Text style={styles.warningText}>{warning}</Text>
              {items.some((i) => i.mode !== "conversation") ? (
                <Text style={styles.warningText}>{t("rewind.filesWarning")}</Text>
              ) : null}
              {!isFetching && preview ? (
                <>
                  <Text style={styles.counts}>{rewindSummary(t, preview)}</Text>
                  {supportsKeep ? (
                    <RewindKeep
                      inMenu
                      count={preview.keepCount ?? 0}
                      checked={keepMessages}
                      onChange={setKeepMessages}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          ) : (
            <Text style={styles.warningText}>{t("rewind.warning")}</Text>
          )}
        </View>
        <DropdownMenuSeparator />
        {items.map((item) => (
          <DropdownMenuItem
            key={item.mode}
            closeOnSelect={false}
            disabled={isLocked && pendingMode !== item.mode}
            leading={getIcon(item.mode, theme.colors.foreground)}
            onSelect={handleSelect(item.mode)}
            status={pendingMode === item.mode ? "pending" : undefined}
            testID={item.testID}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

const styles = StyleSheet.create((theme) => ({
  trigger: {
    padding: theme.spacing[1],
    paddingTop: theme.spacing[1],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  triggerDisabled: {
    opacity: theme.opacity[50],
  },
  triggerSlot: {
    alignSelf: "center",
  },
  tooltipText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  warningHeader: {
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[2],
    paddingBottom: theme.spacing[2],
  },
  // YPaseo fork: see YPASEO.md
  summary: { maxWidth: 265, gap: theme.spacing[1] },
  counts: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  warningText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
