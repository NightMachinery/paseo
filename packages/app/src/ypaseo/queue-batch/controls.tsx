/**
 * YPaseo fork: see YPASEO.md (queue-batch-ui). The queue's batch controls: a frame around the
 * messages that go in one turn, and on each row a batchable toggle and moves. Buttons only, so
 * they work by touch and keyboard alike.
 */
import { useCallback, type ReactElement, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import Layers from "lucide-react-native/icons/layers";
import type { AgentQueueEdit } from "@getpaseo/protocol/ypaseo/agent-queue-edit";
import { mutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import { paneContentToolbarIconSize, ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useIsCompactFormFactor } from "@/constants/layout";
import { ICON_SIZE } from "@/styles/theme";
import type { QueueGroupView, QueueRowBatchControls } from "./plan-view";

const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedChevronUp = withUnistyles(ChevronUp);
const ThemedLayers = withUnistyles(Layers);

export type OnQueueEdit = (messageId: string, edit: AgentQueueEdit) => void;

/** Strings of this fork feature: English, with keys a translation can fill later. */
function useQueueBatchStrings() {
  const { t } = useTranslation();
  return {
    sentTogether: (count: number) =>
      t("composer.queue.ypaseo.sentTogether", {
        count,
        defaultValue: "Sent together · {{count}}",
      }),
    sendWithBatch: t("composer.queue.ypaseo.sendWithBatch", { defaultValue: "Send with batch" }),
    sendAlone: t("composer.queue.ypaseo.sendAlone", { defaultValue: "Send on its own" }),
    moveUp: t("composer.queue.ypaseo.moveUp", { defaultValue: "Move up" }),
    moveDown: t("composer.queue.ypaseo.moveDown", { defaultValue: "Move down" }),
    moveBatchUp: t("composer.queue.ypaseo.moveBatchUp", { defaultValue: "Move batch up" }),
    moveBatchDown: t("composer.queue.ypaseo.moveBatchDown", { defaultValue: "Move batch down" }),
  };
}

function MoveButtons({
  upLabel,
  downLabel,
  canMoveUp,
  canMoveDown,
  disabled,
  onMove,
}: {
  upLabel: string;
  downLabel: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled: boolean;
  onMove: (direction: "up" | "down") => void;
}): ReactElement {
  const isCompact = useIsCompactFormFactor();
  const iconSize = paneContentToolbarIconSize(isCompact);
  const up = useCallback(() => onMove("up"), [onMove]);
  const down = useCallback(() => onMove("down"), [onMove]);
  return (
    <>
      <ToolbarButton
        label={upLabel}
        tooltipSide="top"
        compact={isCompact}
        disabled={disabled || !canMoveUp}
        onPress={up}
      >
        <ThemedChevronUp size={iconSize} uniProps={mutedIconColorMapping} />
      </ToolbarButton>
      <ToolbarButton
        label={downLabel}
        tooltipSide="top"
        compact={isCompact}
        disabled={disabled || !canMoveDown}
        onPress={down}
      >
        <ThemedChevronDown size={iconSize} uniProps={mutedIconColorMapping} />
      </ToolbarButton>
    </>
  );
}

/** A row's toggle and moves. Inside a batch the moves reorder the batch. */
export function QueueRowBatchControlsView({
  controls,
  disabled,
  onEdit,
}: {
  controls: QueueRowBatchControls;
  disabled: boolean;
  onEdit: OnQueueEdit;
}): ReactElement {
  const strings = useQueueBatchStrings();
  const isCompact = useIsCompactFormFactor();
  const iconSize = paneContentToolbarIconSize(isCompact);
  const { messageId, batchable } = controls;
  const toggle = useCallback(
    () => onEdit(messageId, { kind: "batchable", batchable: !batchable }),
    [onEdit, messageId, batchable],
  );
  const move = useCallback(
    (direction: "up" | "down") => onEdit(messageId, { kind: "move", direction, scope: "message" }),
    [onEdit, messageId],
  );
  return (
    <>
      <ToolbarButton
        label={batchable ? strings.sendAlone : strings.sendWithBatch}
        tooltipSide="top"
        compact={isCompact}
        selected={batchable}
        disabled={disabled}
        onPress={toggle}
        testID="queue-row-batchable"
      >
        <ThemedLayers size={iconSize} uniProps={mutedIconColorMapping} />
      </ToolbarButton>
      <MoveButtons
        upLabel={strings.moveUp}
        downLabel={strings.moveDown}
        canMoveUp={controls.canMoveUp}
        canMoveDown={controls.canMoveDown}
        disabled={disabled}
        onMove={move}
      />
    </>
  );
}

/** Messages that go in one turn, framed together, with moves for the whole batch. */
export function QueueBatchFrame<Row>({
  group,
  disabled,
  onEdit,
  children,
}: {
  group: QueueGroupView<Row>;
  disabled: boolean;
  onEdit: OnQueueEdit;
  children: ReactNode;
}): ReactElement {
  const strings = useQueueBatchStrings();
  const label = strings.sentTogether(group.rows.length);
  const move = useCallback(
    (direction: "up" | "down") => onEdit(group.leadId, { kind: "move", direction, scope: "turn" }),
    [onEdit, group.leadId],
  );
  return (
    <View style={styles.frame} role="group" aria-label={label} testID="queue-batch-group">
      <View style={styles.header}>
        <ThemedLayers size={ICON_SIZE.xs} uniProps={mutedIconColorMapping} />
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <View style={styles.headerActions}>
          <MoveButtons
            upLabel={strings.moveBatchUp}
            downLabel={strings.moveBatchDown}
            canMoveUp={group.canMoveUp}
            canMoveDown={group.canMoveDown}
            disabled={disabled}
            onMove={move}
          />
        </View>
      </View>
      <View style={styles.rows}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  frame: {
    gap: theme.spacing[1],
    padding: theme.spacing[1],
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.borderAccent,
    backgroundColor: theme.colors.surface2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingLeft: theme.spacing[2],
  },
  label: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  rows: {
    gap: theme.spacing[1],
  },
}));
