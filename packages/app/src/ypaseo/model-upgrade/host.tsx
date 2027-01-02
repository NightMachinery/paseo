import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePathname } from "expo-router";
import ArrowUpCircle from "lucide-react-native/icons/circle-arrow-up";
import { useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import type { CommandCenterContribution } from "@/command-center/contributions";
import { getCommandCenterIcon } from "@/command-center/icon";
import { useCommandCenterActions } from "@/command-center/provider";
import { useSidebarCallouts } from "@/contexts/sidebar-callout-context";
import { useHostQuery } from "@/data/host-query";
import { daemonConfigQueryKey } from "@/data/daemon-config";
import { schedulesQueryBaseKey } from "@/schedules/aggregated-schedules";
import { useHosts, useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useHostFeature } from "@/runtime/host-features";
import { useSessionStore } from "@/stores/session-store";
import {
  useActiveWorkspaceSelection,
  useLastWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import { Button } from "@/components/ui/button";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { hostIdFromPathname } from "@/plugins/routes";
import { dismissalKey, familyKey } from "./model";
import { UpgradeSheet } from "./sheet";

interface Opening {
  serverId: string;
  only?: string;
}
const useOpening = create<{ current: Opening | null }>(() => ({ current: null }));
function open(serverId: string, only?: string) {
  useOpening.setState({ current: { serverId, only } });
}
function close() {
  useOpening.setState({ current: null });
}
const previewKey = (id: string) => ["model-upgrades", id] as const;
function usePreview(serverId: string) {
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "modelUpgrade");
  const permissions = useSessionStore((state) => state.sessions[serverId]?.serverInfo?.permissions);
  const enabled = Boolean(
    client &&
    supported &&
    connected &&
    (!permissions ||
      (permissions.includes("workspace.write") && permissions.includes("workspace.read"))),
  );
  const query = useHostQuery({
    serverId,
    queryKey: previewKey(serverId),
    enabled,
    dataShape: "value",
    staleTimeMs: 30000,
    read: (host) => host.previewModelUpgrades(),
  });
  return { enabled, client, query };
}
export function UpgradeButton({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const { enabled, query } = usePreview(serverId);
  const handleOpen = useCallback(() => open(serverId), [serverId]);
  if (!enabled) return null;
  const n = query.data?.families.reduce((sum, f) => sum + f.live + f.closed, 0) ?? 0;
  return (
    <Button testID="model-upgrade-button" leftIcon={ArrowUpCircle} onPress={handleOpen}>
      {t("modelUpgrade.button") + (n ? " (" + n + ")" : "")}
    </Button>
  );
}
function Dialog({ serverId, only }: Opening) {
  const { t } = useTranslation();
  const cache = useQueryClient();
  const { client, query, enabled } = usePreview(serverId);
  const [snapshot, setSnapshot] = useState(query.data);
  useEffect(() => {
    if (!snapshot && query.data) setSnapshot(query.data);
  }, [snapshot, query.data]);
  const header = useMemo(() => ({ title: t("modelUpgrade.title") }), [t]);
  const retry = useCallback(() => void query.refetch(), [query]);
  const apply = useCallback(
    async (selection: import("@getpaseo/protocol/messages").ModelUpgradeSelection) => {
      if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
      try {
        return await client.applyModelUpgrades(selection);
      } finally {
        for (const queryKey of [
          previewKey(serverId),
          daemonConfigQueryKey(serverId),
          schedulesQueryBaseKey,
        ])
          void cache.invalidateQueries({ queryKey });
      }
    },
    [cache, client, serverId, t],
  );
  if (!snapshot || !client || !enabled)
    return (
      <AdaptiveModalSheet visible onClose={close} header={header}>
        <Button loading={query.isFetching} onPress={retry} disabled={!enabled}>
          {enabled ? t("common.actions.retry") : t("workspace.terminal.hostDisconnected")}
        </Button>
      </AdaptiveModalSheet>
    );
  return <UpgradeSheet data={snapshot} only={only} close={close} apply={apply} />;
}
export function ModelUpgradeHost() {
  const { t } = useTranslation();
  const path = usePathname();
  const route = hostIdFromPathname(path.replace(/^\/settings\/hosts\//, "/h/"));
  const active = useActiveWorkspaceSelection();
  const last = useLastWorkspaceSelection();
  const hosts = useHosts();
  const serverId =
    route ?? active?.serverId ?? last?.serverId ?? (hosts.length === 1 ? hosts[0].serverId : "");
  const opening = useOpening((state) => state.current);
  const { enabled, query, client } = usePreview(serverId);
  const cache = useQueryClient();
  useEffect(() => {
    if (!enabled || !client) return;
    return client.on("providers_snapshot_update", () => {
      void cache.invalidateQueries({ queryKey: previewKey(serverId) });
    });
  }, [cache, client, enabled, serverId]);
  const callouts = useSidebarCallouts();
  const data = query.data;
  useEffect(() => {
    if (!enabled || !data) return;
    const stops = data.families.map((f) => {
      const key = familyKey(f);
      const id = "model-upgrade:" + dismissalKey(serverId, f);
      const agents = f.closed + f.live;
      const details = [f.providerLabel];
      if (agents)
        details.push(
          t(agents === 1 ? "modelUpgrade.olderOne" : "modelUpgrade.older", {
            count: agents,
            family: f.label,
          }),
        );
      if (!agents) details.push(f.label);
      for (const kind of ["profiles", "schedules"] as const) {
        const count = data[kind].filter((p) => familyKey(p) === key).length;
        if (count) details.push(t(`modelUpgrade.${kind}`) + " (" + count + ")");
      }
      return callouts.show({
        id,
        dismissalKey: id,
        title: t("modelUpgrade.available", { model: f.latest.label }),
        description: details.join(" · "),
        dismissible: false,
        testID: "model-upgrade-offer",
        actions: [
          {
            label: t("modelUpgrade.offer"),
            onPress: () => open(serverId, key),
            variant: "primary",
          },
          {
            label: t("common.actions.dismiss"),
            onPress: () => callouts.dismiss(id),
            variant: "secondary",
          },
        ],
      });
    });
    return () => stops.forEach((stop) => stop());
  }, [enabled, data, callouts, serverId, t]);
  const actions = useMemo<CommandCenterContribution[]>(
    () => [
      {
        id: "update-agent-models",
        group: "settings",
        groupRank: 5,
        rank: 5,
        visibility: "query",
        keywords: ["upgrade", "bump", "latest model"],
        presentation: {
          kind: "action",
          title: t("modelUpgrade.title"),
          icon: getCommandCenterIcon(ArrowUpCircle),
        },
        run: () => open(serverId),
      },
    ],
    [t, serverId],
  );
  useCommandCenterActions({ sourceId: "model-upgrade", enabled, actions });
  return opening ? <Dialog key={opening.serverId} {...opening} /> : null;
}
