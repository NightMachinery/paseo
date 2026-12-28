// YPaseo fork: see YPASEO.md (Disconnected hosts). While the app cannot reach a host, what it
// last heard about the host's agents may no longer be true, so their marks say "Disconnected"
// instead of the last known state.
import type { SidebarStateBucket } from "@/utils/sidebar-agent-state";

/** A dropped connection usually returns within a second or two; do not flicker for those. */
export const DISCONNECTED_AFTER_MS = 5000;

// Fork-only text, in English only (YPASEO.md: no locale files).
export const DISCONNECTED_LABEL = "Disconnected";

/** What a mark shows: the last known state, or "disconnected". No mark stays no mark. */
export function shownStateBucket<T extends SidebarStateBucket | null>(
  bucket: T,
  hostDisconnected: boolean | undefined,
): T | "disconnected" {
  return bucket !== null && hostDisconnected ? "disconnected" : bucket;
}

export interface DisconnectedHostTracker {
  /** Call on every change of a host's connection, with whether it is online. */
  update(serverId: string, online: boolean): void;
  forget(serverId: string): void;
}

export function createDisconnectedHostTracker(
  setDisconnected: (serverId: string, disconnected: boolean) => void,
): DisconnectedHostTracker {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const disconnected = new Set<string>();

  const forget = (serverId: string) => {
    clearTimeout(timers.get(serverId));
    timers.delete(serverId);
    disconnected.delete(serverId);
  };

  return {
    forget,
    update(serverId, online) {
      if (online) {
        forget(serverId);
        setDisconnected(serverId, false);
        return;
      }
      // A host that keeps retrying alternates between connecting and offline. That is one
      // disconnection, counted from its start.
      if (timers.has(serverId) || disconnected.has(serverId)) return;
      timers.set(
        serverId,
        setTimeout(() => {
          timers.delete(serverId);
          disconnected.add(serverId);
          setDisconnected(serverId, true);
        }, DISCONNECTED_AFTER_MS),
      );
    },
  };
}
