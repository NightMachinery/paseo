// YPaseo fork: see YPASEO.md. SPC n W: the New workspace screen on the project of the workspace
// shown. Paseo's own action for it went when upstream gave New workspace that start; here New
// workspace starts on the scratch project, so the two stay apart.
import { router } from "expo-router";
import { useSessionStore } from "@/stores/session-store";
import { selectWorkspace } from "@/stores/session-store-hooks/selectors";
import { buildNewWorkspaceRoute } from "@/utils/host-routes";
import { getEvilAppState, isWorkspaceShown } from "../engine/app-state";
import type { EvilCommandDefinition } from "./registry";

function openOnThisProject(): boolean {
  const shown = getEvilAppState().workspace;
  if (!shown) {
    return false;
  }
  const workspace = selectWorkspace(useSessionStore.getState(), shown.serverId, shown.workspaceId);
  if (workspace?.projectKind !== "git" || !workspace.projectId) {
    return false;
  }
  router.navigate(
    buildNewWorkspaceRoute({
      serverId: shown.serverId,
      sourceDirectory: workspace.projectRootPath ?? undefined,
      projectId: workspace.projectId,
    }),
  );
  return true;
}

export const WORKTREE_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "worktree-new",
    label: "New worktree",
    aliases: ["workspace in this project"],
    when: isWorkspaceShown,
    need: "a git workspace",
    run: openOnThisProject,
  },
];
