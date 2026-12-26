// YPaseo fork: see YPASEO.md (workspace starters). `paseo://starter/<id>`: the desktop app opens the
// New workspace screen of this computer's host with the starter's list open.
import { useCallback, useEffect, useState } from "react";
import { router, usePathname } from "expo-router";
import { listenToDesktopEvent } from "@/desktop/electron/events";
import { getDesktopHost } from "@/desktop/host";
import { useLocalDaemonServerIdState } from "@/hooks/use-is-local-daemon";
import { useHosts } from "@/runtime/host-runtime";
import { useIsLastWorkspaceSelectionHydrated } from "@/stores/navigation-active-workspace-store";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { useStarterRequest } from "./starter-request";

const EVENT = "ypaseo-starter-link";
const TAKE_COMMAND = "ypaseo_take_starter_link";

/** The host a link is for: the one on this computer, else the first one known. */
function useLinkHost(): string | null {
  const local = useLocalDaemonServerIdState();
  const hosts = useHosts();
  if (local.status === "loading") return null;
  const serverId = local.status === "resolved" ? local.serverId : null;
  if (!serverId) return hosts[0]?.serverId ?? null;
  return hosts.some((host) => host.serverId === serverId) ? serverId : null;
}

export function StarterLinkListener({ startupBlocked }: { startupBlocked: boolean }) {
  const [asked, setAsked] = useState<string | null>(null);
  const serverId = useLinkHost();
  const pathname = usePathname();
  const isRestored = useIsLastWorkspaceSelectionHydrated();
  // The first screens of a start redirect, which would undo going anywhere else.
  const isStarting = startupBlocked || !isRestored || /^\/(h\/[^/]+\/?)?$/.test(pathname);

  const take = useCallback(async () => {
    const id = await getDesktopHost()?.invoke?.(TAKE_COMMAND);
    if (typeof id === "string") setAsked(id);
  }, []);
  useEffect(() => {
    if (!getDesktopHost()?.invoke) return;
    const onError = (error: unknown) => console.warn("[ypaseo] no starter links", error);
    const listening = listenToDesktopEvent(EVENT, () => void take().catch(onError));
    // The link that started the app came before this.
    listening.then(take).catch(onError);
    return () => void listening.then((stop) => stop()).catch(() => {});
  }, [take]);

  useEffect(() => {
    if (!asked || !serverId || isStarting) return;
    setAsked(null);
    useStarterRequest.setState({ list: asked });
    router.navigate(buildNewWorkspaceRoute({ serverId }));
  }, [asked, isStarting, serverId]);
  return null;
}
