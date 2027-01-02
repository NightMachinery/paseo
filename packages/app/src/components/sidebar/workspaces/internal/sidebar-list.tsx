import { useCallback, useEffect, useMemo, type MutableRefObject, type ReactNode } from "react";
import { View } from "react-native";
import type { GestureType } from "react-native-gesture-handler";
import { StyleSheet } from "react-native-unistyles";
import {
  SidebarListScroll,
  useSidebarListBottomInsets,
} from "@/components/sidebar/sidebar-list-scroll";
import { SidebarToastStage } from "@/components/sidebar/sidebar-toast-region";
import { useSidebarWorkspacePinController } from "@/hooks/use-sidebar-workspace-pin";
import { registerSidebarVisibleWorkspaceKeysReader } from "@/sidebar-selection";
import { useToast } from "@/contexts/toast-context";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planPinnedSidebarReorder } from "@/hooks/use-sidebar-pins";
import { useSidebarOrderStore } from "@/stores/sidebar-order-store";
import { persistRowReorder, persistSectionReorder, toggleSidebarFold } from "./actions";
import { useSidebarModelStores, useSidebarVisualSnapshot } from "./model-provider";
import { collectVisibleKeys } from "./projection";
import { SidebarSectionView, type SidebarSectionCallbacks } from "./sidebar-section";
import { SidebarWorkspaceSwitchProvider } from "./sidebar-workspace-switch-context";
import type { Fold, RowOrder, SectionOrder } from "./types";

export interface SidebarWorkspaceListProps {
  /** Called before navigating to a new-workspace creation route (never for workspace switching). */
  onBeforeCreateNavigate?: () => void;
  onAddProject?: () => void;
  onImportSession?: () => void;
  /** Gesture ref for coordinating with parent gestures (e.g., sidebar close). */
  parentGestureRef?: MutableRefObject<GestureType | undefined>;
  /** Scrolls ahead of the first section. */
  leading?: ReactNode;
}

/**
 * The single generic sidebar workspace list. Renders `SidebarSection[]` from the unified
 * projection strictly from section data and declared capabilities.
 */
export function SidebarWorkspaceList({
  onBeforeCreateNavigate,
  onAddProject,
  onImportSession,
  parentGestureRef,
  leading,
}: SidebarWorkspaceListProps) {
  const stores = useSidebarModelStores();
  const { projection, scrollResetVersion } = useSidebarVisualSnapshot();
  const { toasts: toastsEnd } = useSidebarListBottomInsets();
  const toastAreaStyle = useMemo(() => [styles.toastArea, { bottom: toastsEnd }], [toastsEnd]);
  const onToggleWorkspacePin = useSidebarWorkspacePinController();

  // Supply committed visible keys directly from the external snapshot stores (zero render-time refs).
  useEffect(() => {
    return registerSidebarVisibleWorkspaceKeysReader(() =>
      collectVisibleKeys(
        stores.visualStore.getSnapshot().projection.sections,
        stores.selectionStore.getEffectiveKey(),
      ),
    );
  }, [stores]);

  const onToggleFold = useCallback((fold: Fold) => {
    toggleSidebarFold(fold);
  }, []);

  const onToggleMore = useCallback(
    (expandKey: string) => {
      stores.toggleExpanded(expandKey);
    },
    [stores],
  );

  const toast = useToast();
  const onReorderRows = useCallback(
    (order: RowOrder, reorderedVisibleKeys: string[]) => {
      if (order.kind !== "pins" || !order.groups || order.groups.syncedHostIds.size === 0) {
        persistRowReorder(order, reorderedVisibleKeys);
        return;
      }
      const pins = order.groups;
      const byKey = new Map(pins.pinnedChats.map((row) => [row.workspaceKey, row]));
      const store = useSidebarOrderStore.getState();
      const plan = planPinnedSidebarReorder({
        current: pins,
        reordered: reorderedVisibleKeys.flatMap((key) => byKey.get(key) ?? []),
        localOrder: store.getPinnedWorkspaceOrder(),
        now: new Date().toISOString(),
      });
      if (plan.localOrder) store.setPinnedWorkspaceOrder(plan.localOrder);
      for (const [serverId, keys] of plan.keysByHost) {
        const client = getHostRuntimeStore().getClient(serverId);
        if (!client) {
          toast.error("The pin order could not be saved because its host is disconnected");
          continue;
        }
        void client
          .setWorkspacePinnedSortKeys(keys)
          .catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : String(error)),
          );
      }
    },
    [toast],
  );

  const onReorderSections = useCallback((order: SectionOrder, reorderedVisibleKeys: string[]) => {
    persistSectionReorder(order, reorderedVisibleKeys);
  }, []);

  const callbacks = useMemo<SidebarSectionCallbacks>(
    () => ({
      onToggleFold,
      onToggleMore,
      onReorderRows,
      onReorderSections,
      onToggleWorkspacePin,
      onBeforeCreateNavigate,
      onAddProject,
      onImportSession,
      parentGestureRef,
    }),
    [
      onAddProject,
      onBeforeCreateNavigate,
      onImportSession,
      onReorderRows,
      onReorderSections,
      onToggleFold,
      onToggleMore,
      onToggleWorkspacePin,
      parentGestureRef,
    ],
  );

  return (
    <SidebarWorkspaceSwitchProvider>
      <View style={styles.container}>
        <View style={styles.listArea}>
          <SidebarListScroll
            leading={leading}
            testID={projection.scrollTestID}
            scrollResetKey={scrollResetVersion}
          >
            {projection.sections.map((section) => (
              <SidebarSectionView key={section.key} section={section} callbacks={callbacks} />
            ))}
          </SidebarListScroll>
        </View>
        <View style={toastAreaStyle} pointerEvents="box-none">
          <SidebarToastStage />
        </View>
      </View>
    </SidebarWorkspaceSwitchProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listArea: {
    flex: 1,
    minHeight: 0,
  },
  toastArea: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
});
