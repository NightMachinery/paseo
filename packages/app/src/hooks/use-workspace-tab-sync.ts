import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { syncsWorkspaceSplits } from "@getpaseo/protocol/workspace-tab-layout";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { supportsDesktopPaneSplits } from "@/constants/layout";
import { getIsElectron } from "@/constants/platform";
import { useSessionStore, type WorkspaceDescriptor } from "@/stores/session-store";
import { useToast } from "@/contexts/toast-context";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useHostFeatureAvailability } from "@/runtime/host-features";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { createWorkspaceTabSync, openTabBeforeSync } from "@/stores/workspace-tab-sync";

export function useWorkspaceTabSync(input: {
  serverId: string;
  workspaceId: string;
  workspaceKey: string | null;
  client: DaemonClient | null;
  connected: boolean;
  hydrated: boolean;
  compact: boolean;
  workspace: WorkspaceDescriptor | null;
}) {
  const { serverId, workspaceId, workspaceKey, client, connected, hydrated, compact, workspace } =
    input;
  const desktop = getIsElectron() || (supportsDesktopPaneSplits() && !compact);
  const hasWorkspace = workspace !== null;
  const remoteLayout = workspace?.tabLayout;
  // COMPAT(workspaceTabSync): older daemons continue to use the device's local layout.
  const supported = useHostFeatureAvailability(serverId, "workspaceTabSync");
  const enabled = supported === true;
  const permissions = useSessionStore((state) => state.sessions[serverId]?.serverInfo?.permissions);
  const canWrite = permissions?.includes("workspace.write") === true;
  const { config } = useDaemonConfig(
    enabled && permissions?.includes("daemon.read") ? serverId : null,
  );
  const syncSplits = syncsWorkspaceSplits(config?.workspaceSplitSync ?? "off", desktop);
  const toast = useToast();
  const onError = useRef(toast.error);
  const controller = useRef<ReturnType<typeof createWorkspaceTabSync> | null>(null);
  const [readyWorkspace, setReadyWorkspace] = useState<string | null>(null);

  useLayoutEffect(() => {
    onError.current = toast.error;
  }, [toast.error]);

  useLayoutEffect(() => {
    if (!enabled || !client || !hydrated || !workspaceKey) return;
    setReadyWorkspace(null);
    const connection = createWorkspaceTabSync({
      client,
      workspaceId,
      workspaceKey,
      onReady: (ready) => setReadyWorkspace(ready ? workspaceKey : null),
      onError: (error) => onError.current(error instanceof Error ? error.message : String(error)),
    });
    controller.current = connection;
    return () => {
      connection.dispose();
      controller.current = null;
    };
  }, [client, enabled, hydrated, workspaceId, workspaceKey]);

  useLayoutEffect(() => {
    // Nothing takes the opens queued before this host said it keeps no shared tabs.
    if (supported !== false || !workspaceKey) return;
    const layout = useWorkspaceLayoutStore.getState();
    if (layout.pendingSharedTabEditsByWorkspace[workspaceKey]) {
      layout.setPendingSharedTabEdits(workspaceKey, []);
    }
  }, [supported, workspaceKey]);

  useLayoutEffect(() => {
    controller.current?.update({
      connected,
      desktop,
      syncSplits,
      canWrite,
      hasWorkspace,
      state: remoteLayout,
    });
  }, [
    client,
    enabled,
    hydrated,
    connected,
    desktop,
    remoteLayout,
    syncSplits,
    canWrite,
    hasWorkspace,
    workspaceId,
    workspaceKey,
  ]);

  const allowsAutoOpenTerminal = useCallback(
    (terminalId: string) => controller.current?.allowsAutoOpenTerminal(terminalId) ?? true,
    [],
  );
  return {
    ready: hydrated && (!enabled || !connected || readyWorkspace === workspaceKey),
    allowsAutoOpenTerminal,
    /** Until the host has answered, no controller records a tab that a link opens. */
    openThrough: supported === null ? openTabBeforeSync : undefined,
  };
}
