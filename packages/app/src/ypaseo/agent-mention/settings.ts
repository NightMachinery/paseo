// YPaseo fork: see YPASEO.md ("@@"). Whether the "@@" list shows agent-desk's nodes, on this device.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

const mentionSettingsSchema = z.object({ deskNodes: z.boolean().catch(true) });
type MentionSettings = z.infer<typeof mentionSettingsSchema>;

export const useMentionSettings = create<MentionSettings>()(
  persist<MentionSettings>(() => ({ deskNodes: true }), {
    name: "ypaseo-agent-mention-settings",
    storage: createValidatedPersistStorage(AsyncStorage, mentionSettingsSchema),
  }),
);
