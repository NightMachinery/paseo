// YPaseo fork: see YPASEO.md (microphone hold). This device's choice.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

export const HOLD_MINUTES = [2, 5, 10, 20, 30] as const;

const schema = z.object({
  afterRecording: z.boolean().catch(false),
  minutes: z.number().int().min(1).max(120).catch(10),
});
type Preferences = z.infer<typeof schema>;

export const useMicHoldPreferences = create<Preferences>()(
  persist<Preferences>(() => ({ afterRecording: false, minutes: 10 }), {
    name: "ypaseo-mic-hold",
    storage: createValidatedPersistStorage(AsyncStorage, schema),
  }),
);

/** When the microphone that is held open closes by itself, or null when none is. */
export const useMicHoldUntil = create<{ until: number | null }>(() => ({ until: null }));
