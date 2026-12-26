// YPaseo fork: see YPASEO.md. The off switch for evil, the modal key layer: a persisted setting
// of its own (not in the upstream app settings blob), shown in Settings and toggled by `SPC t k`
// or the command center's "Toggle modal keys". Off means stock key behaviour, apart from the
// `:global` keymap (M-x, M-RET and what the user's keys.edn adds there), which stays active.
//
// The stored value is null until the user toggles it; null means the installer's default, or else
// the build's, which is off unless it sets EXPO_PUBLIC_YPASEO_MODAL_KEYS=on (the owner's builds do).
import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";
import { getYpaseoDefaults } from "@/ypaseo/defaults";

export const EVIL_SETTINGS_STORAGE_KEY = "ypaseo-evil-settings";

const evilSettingsSchema = z.object({
  enabled: z.boolean().nullable().catch(null),
});
type EvilSettings = z.infer<typeof evilSettingsSchema>;

export const EVIL_SETTINGS_TEXT = {
  title: "Modal keys",
  description:
    "Vim and Doom Emacs style keys: letters are commands outside text boxes, SPC opens the leader. Off by default.",
  toggleLabel: "Toggle modal keys",
  enabledNotice: "Modal keys on",
  disabledNotice: "Modal keys off",
} as const;

/** Whether this build turns modal keys on when the user never chose. */
export const EVIL_BUILD_DEFAULT = process.env.EXPO_PUBLIC_YPASEO_MODAL_KEYS === "on";

export const useEvilSettingsStore = create<EvilSettings>()(
  persist<EvilSettings>(() => ({ enabled: null }), {
    name: EVIL_SETTINGS_STORAGE_KEY,
    storage: createValidatedPersistStorage(AsyncStorage, evilSettingsSchema),
  }),
);

/** The user's explicit choice wins; without one, the build default. */
export function resolveEvilEnabled(input: { stored: boolean | null; buildDefault: boolean }) {
  return input.stored ?? input.buildDefault;
}

/** Whether evil handles keys: its saved value has been read, and it is on. The only place that
 * combines the user's choice with the build default. */
export function isYpaseoEvilEnabled(): boolean {
  if (!useEvilSettingsStore.persist.hasHydrated()) {
    return false;
  }
  return resolveEvilEnabled({
    stored: useEvilSettingsStore.getState().enabled,
    buildDefault: getYpaseoDefaults().modalKeys ?? EVIL_BUILD_DEFAULT,
  });
}

function subscribeEvilSettings(listener: () => void): () => void {
  const unsubscribeState = useEvilSettingsStore.subscribe(listener);
  const unsubscribeHydration = useEvilSettingsStore.persist.onFinishHydration(listener);
  return () => {
    unsubscribeState();
    unsubscribeHydration();
  };
}

/** For components: isYpaseoEvilEnabled, re-rendering when it changes. */
export function useYpaseoEvilEnabled(): boolean {
  return useSyncExternalStore(subscribeEvilSettings, isYpaseoEvilEnabled, isYpaseoEvilEnabled);
}

export function setEvilEnabled(enabled: boolean): void {
  useEvilSettingsStore.setState({ enabled });
}

export function toggleEvilEnabled(): boolean {
  const next = !isYpaseoEvilEnabled();
  setEvilEnabled(next);
  return next;
}
