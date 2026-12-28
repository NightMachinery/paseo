// YPaseo fork: see YPASEO.md. `n` and `N`: the next or previous workspace that needs the user
// (waiting for a permission or an answer, finished unread, failed), in sidebar order, wrapping.
// The status comes from the same derivation the sidebar's status dots use
// (deriveShownWorkspaceStatus over the session store), not from the DOM. The order is the
// sidebar's rendered rows, then any other workspace (in a collapsed project, say) after them.

import { useCreateFlowStore } from "@/stores/create-flow-store";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { deriveShownWorkspaceStatus } from "@/workspace-status";
import { getEvilAppState } from "../engine/app-state";
import { sidebarElement, isVisible } from "../engine/focus.web";
import { showEvilFeedback } from "../engine/store";
import { attentionTarget, type AttentionBucket } from "./attention-order";
import type { EvilCommandDefinition } from "./registry";

export const ATTENTION_TEXT = {
  none: "No workspace needs attention",
  onlyHere: "No other workspace needs attention",
} as const;

const ROW_PREFIX = "sidebar-workspace-row-";

function sidebarOrder(): string[] {
  const root = sidebarElement();
  if (!root) {
    return [];
  }
  return [...root.querySelectorAll<HTMLElement>(`[data-testid^="${ROW_PREFIX}"]`)]
    .filter(isVisible)
    .map((row) => (row.getAttribute("data-testid") ?? "").slice(ROW_PREFIX.length));
}

interface WorkspaceStatusView {
  order: string[];
  buckets: Map<string, AttentionBucket>;
}

/** Every known workspace's status bucket, keyed as the sidebar keys rows (serverId:workspaceId). */
function workspaceStatuses(): WorkspaceStatusView {
  const sessions = useSessionStore.getState().sessions;
  const pendingCreateAttempts = useCreateFlowStore.getState().pendingByDraftId;
  const buckets = new Map<string, AttentionBucket>();
  const known: string[] = [];
  for (const [serverId, session] of Object.entries(sessions)) {
    if (!session) {
      continue;
    }
    for (const workspace of session.workspaces.values()) {
      const key = `${serverId}:${workspace.id}`;
      known.push(key);
      buckets.set(
        key,
        deriveShownWorkspaceStatus({
          serverId,
          workspace,
          pendingCreateAttempts,
          hostDisconnected: session.hostDisconnected,
          workspaceAgentActivity: session.workspaceAgentActivity,
        }).status,
      );
    }
  }
  const shown = sidebarOrder();
  const rest = known.filter((key) => !shown.includes(key));
  return { order: [...shown, ...rest], buckets };
}

function goToAttention(direction: 1 | -1, count: number): boolean {
  const { order, buckets } = workspaceStatuses();
  const workspace = getEvilAppState().workspace;
  const current = workspace ? `${workspace.serverId}:${workspace.workspaceId}` : null;
  const target = attentionTarget({
    order,
    bucketOf: (key) => buckets.get(key) ?? null,
    current,
    direction,
    count,
  });
  if (!target) {
    showEvilFeedback(ATTENTION_TEXT.none);
    return true;
  }
  if (target === current) {
    showEvilFeedback(ATTENTION_TEXT.onlyHere);
    return true;
  }
  const split = target.indexOf(":");
  navigateToWorkspace({ serverId: target.slice(0, split), workspaceId: target.slice(split + 1) });
  return true;
}

export const ATTENTION_COMMANDS: readonly EvilCommandDefinition[] = [
  {
    id: "attention-next",
    label: "Next workspace that needs you",
    aliases: ["attention", "unread", "waiting", "permission"],
    repeatable: true,
    run: (count) => goToAttention(1, count),
  },
  {
    id: "attention-prev",
    label: "Previous workspace that needs you",
    aliases: ["attention", "unread", "waiting", "permission"],
    repeatable: true,
    run: (count) => goToAttention(-1, count),
  },
];
