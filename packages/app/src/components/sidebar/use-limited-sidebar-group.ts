import { useMemo } from "react";
import {
  selectSidebarGroupVisibility,
  type SidebarGroupItem,
  type SidebarGroupVisibility,
  type SidebarGroupVisibilityPolicy,
} from "./sidebar-group-visibility";
import type { ActiveWorkspaceSelection } from "@/stores/last-workspace-selection";
import { useGradualReveal, type RevealProgress } from "@/ypaseo/gradual-reveal";

const PINNED_POLICY = { kind: "pinned" } as const;

interface LimitedSidebarGroupInput<T> {
  items: readonly T[];
  selection: ActiveWorkspaceSelection | null;
  /**
   * Whether the user revealed the whole group. The caller owns it: a native drop remounts the
   * rows it moved, and a reveal held inside a row would reset with them.
   */
  expanded: boolean;
  policy?: SidebarGroupVisibilityPolicy<T>;
}

export function useLimitedSidebarGroup<T extends SidebarGroupItem>({
  items,
  selection,
  expanded,
  policy = PINNED_POLICY,
}: LimitedSidebarGroupInput<T>): SidebarGroupVisibility<T> & {
  /** YPaseo fork: see YPASEO.md (Show more). Set while the rows of a reveal are still coming. */
  progress: RevealProgress | null;
} {
  const revealed = useGradualReveal(expanded, items.length);
  return useMemo(() => {
    const visibility = selectSidebarGroupVisibility({
      items,
      expanded: expanded && revealed === "all",
      revealed: revealed === "all" ? 0 : revealed,
      policy,
      selection,
    });
    const isFilling = expanded && revealed !== "all" && visibility.canToggle;
    const shown = visibility.visibleItems.length + (visibility.leadingItem ? 1 : 0);
    return { ...visibility, progress: isFilling ? { shown, total: items.length } : null };
  }, [expanded, items, policy, revealed, selection]);
}
