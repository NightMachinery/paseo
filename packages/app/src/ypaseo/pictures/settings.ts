// YPaseo fork: see YPASEO.md. Whether this device loads an agent's pictures from the internet by
// itself, and which ones were tapped since the app started.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

const pictureSettingsSchema = z.object({ loadByThemselves: z.boolean().catch(false) });
type PictureSettings = z.infer<typeof pictureSettingsSchema>;

export const usePictureSettings = create<PictureSettings>()(
  persist<PictureSettings>(() => ({ loadByThemselves: false }), {
    name: "ypaseo-picture-settings",
    storage: createValidatedPersistStorage(AsyncStorage, pictureSettingsSchema),
  }),
);

/** How often each address was tapped. A tap is for one address: never for a host. */
export const useTappedPictures = create<{ taps: ReadonlyMap<string, number> }>()(() => ({
  taps: new Map(),
}));

export function loadPicture(address: string): void {
  useTappedPictures.setState(({ taps }) => ({
    taps: new Map(taps).set(address, (taps.get(address) ?? 0) + 1),
  }));
}
