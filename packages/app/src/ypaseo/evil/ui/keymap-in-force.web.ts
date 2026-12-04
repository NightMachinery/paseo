// YPaseo fork: see YPASEO.md. The keymap in force, for views that show keys. The user's keys.edn
// can replace it while the app runs (keymap/user-keys.ts), and the React Compiler caches a
// render-time call until its arguments change, so a view that read the runtime directly would
// keep showing the old keys. Reading through the version makes it the cache key.
import { getEvilRuntime } from "../engine/runtime.web";
import type { Keymap } from "../keymap/effective";
import { useUserKeysStore } from "../keymap/user-keys";

/**
 * The keymap in force. The version argument is not read: it is there so a compiled caller's cache
 * keys on it (see useUserKeysStore's keymapVersion).
 */
export function keymapAt(_keymapVersion: number): Keymap {
  return getEvilRuntime().keymap;
}

/** The keymap in force; the view re-renders, and recomputes its keys, when a new one is put in. */
export function useKeymapInForce(): Keymap {
  const keymapVersion = useUserKeysStore((state) => state.keymapVersion);
  return keymapAt(keymapVersion);
}
