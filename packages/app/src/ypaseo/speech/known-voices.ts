// YPaseo fork: see YPASEO.md. Which voice speaks on each host. A sound is kept under the name of its
// voice, and only the host knows that name, so it is remembered for the time without a connection.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";

const STORAGE_KEY = "ypaseo-speech-voices";
/** By host, then by language. Null where the host has no voice. */
const voicesSchema = z.record(z.string(), z.record(z.string(), z.string().nullable()));

interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export function createKnownVoices(storage: Storage = AsyncStorage) {
  let known: z.infer<typeof voicesSchema> = {};
  let loading: Promise<void> | null = null;

  async function read() {
    try {
      const stored = voicesSchema.parse(JSON.parse((await storage.getItem(STORAGE_KEY)) ?? "{}"));
      known = { ...stored, ...known };
    } catch {
      // The next answer of a host tells it again.
    }
  }

  return {
    load: () => (loading ??= read()),
    of: (serverId: string, language: string) => known[serverId]?.[language],
    /** The voices whose sounds this chat may play: its host's, or any if that one is unknown. */
    for(serverId: string | undefined, language: string): string[] {
      const own = serverId === undefined ? undefined : known[serverId]?.[language];
      if (own) return [own];
      const others = Object.values(known).flatMap((voices) => voices[language] ?? []);
      return [...new Set(others)];
    },
    learn(serverId: string, voices: readonly { language: string; voice: string | null }[]) {
      const before = known[serverId] ?? {};
      if (voices.every(({ language, voice }) => before[language] === voice)) return;
      const now = Object.fromEntries(voices.map(({ language, voice }) => [language, voice]));
      known = { ...known, [serverId]: { ...before, ...now } };
      void storage.setItem(STORAGE_KEY, JSON.stringify(known)).catch(() => {});
    },
  };
}

export type KnownVoices = ReturnType<typeof createKnownVoices>;
export const knownVoices = createKnownVoices();
