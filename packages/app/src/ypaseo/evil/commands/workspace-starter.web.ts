// YPaseo fork: see YPASEO.md (workspace starters). Picks one of the items that programs on the
// connected hosts offer and opens the New workspace screen with it, as its project picker would.
import { router } from "expo-router";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { useStarterRequest } from "@/ypaseo/workspace-starters/starter-request";
import { starterItemRows } from "@/ypaseo/workspace-starters/starters";
import { closePalette, fillPalette, openPalette } from "../engine/palette.web";
import { showEvilFeedback } from "../engine/store";
import type { PlaceEntry } from "./picker-order";
import type { EvilCommandDefinition } from "./registry";

const NOTHING = "No program offers a workspace to start";

function starterHosts() {
  const store = getHostRuntimeStore();
  return store.getHosts().flatMap(({ serverId, label }) => {
    const snapshot = store.getSnapshot(serverId);
    const client = snapshot?.client;
    if (!client || !isHostRuntimeConnected(snapshot)) return [];
    if (!client.getLastServerInfoMessage()?.features?.workspaceStarters) return [];
    return [{ serverId, label, client }];
  });
}

type StarterHost = ReturnType<typeof starterHosts>[number];

async function rowsOf({ serverId, label: host, client }: StarterHost, showHost: boolean) {
  const starters = await client.listWorkspaceStarters();
  const rows = starters.flatMap((starter) => starterItemRows(starter, { named: true }));
  return rows.map(
    ({ option, starter, item }): Omit<PlaceEntry, "order"> => ({
      kind: "place",
      place: "starter",
      key: `${serverId}:${option.id}`,
      id: option.id,
      label: option.label,
      aliases: [starter.title],
      detail: [option.description, showHost ? host : null].filter(Boolean).join(" · "),
      current: false,
      status: null,
      run: () => {
        useStarterRequest.setState({ choice: { serverId, starter, item } });
        router.navigate(buildNewWorkspaceRoute({ serverId }));
      },
    }),
  );
}

function openStarters(): boolean {
  const hosts = starterHosts();
  if (hosts.length === 0) return false;
  // Open at once, so what is typed while the hosts answer narrows the list.
  const serial = openPalette({ purpose: "starter", count: null, loading: true });
  void (async () => {
    const answers = await Promise.allSettled(hosts.map((host) => rowsOf(host, hosts.length > 1)));
    const rows = answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
    const places = rows.map((row, order) => Object.assign(row, { order }));
    if (!fillPalette(serial, places) || places.length > 0) return;
    closePalette("dismissed");
    showEvilFeedback(NOTHING);
  })();
  return true;
}

export const STARTER_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "workspace-starter",
    label: "Start a workspace a program offers",
    description: "Pick an item of a workspace starter and open a new workspace for it",
    aliases: ["starter", "shortcut", "new workspace"],
    when: () => starterHosts().length > 0,
    need: "a host with workspace starters",
    run: openStarters,
  },
];
