// YPaseo fork: see YPASEO.md ("Reading place"). One place per chat, in memory and in AsyncStorage.
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import type { ReadingPlace } from "./store";

/** The oldest are forgotten; those chats open as if they had none. */
export const MAX_READING_PLACES = 200;
const SAVE_DELAY_MS = 500;

const placesSchema = z.array(
  z.tuple([
    z.string(),
    z.object({
      rowId: z.string(),
      offset: z.number(),
      epoch: z.string().nullable(),
      seq: z.number().nullable(),
    }),
  ]),
);

const isSamePlace = (left: ReadingPlace, right: ReadingPlace) =>
  left.rowId === right.rowId && left.offset === right.offset && left.seq === right.seq;

export function createPlaceStore(storageKey: string) {
  const places = new Map<string, ReadingPlace>();
  /** Chats written to since the app started: what is stored for them is older. */
  const written = new Set<string>();
  let loading: Promise<void> | null = null;
  let loaded = false;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  function save(): void {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    void AsyncStorage.setItem(storageKey, JSON.stringify([...places])).catch(() => {});
  }

  function scheduleSave(): void {
    // Until the stored places are read, saving would lose them.
    if (loaded && !saveTimer) saveTimer = setTimeout(save, SAVE_DELAY_MS);
  }

  async function readStored(): Promise<void> {
    let stored: [string, ReadingPlace][] = [];
    try {
      const text = await AsyncStorage.getItem(storageKey);
      const parsed = placesSchema.safeParse(text ? JSON.parse(text) : []);
      if (parsed.success) stored = parsed.data;
    } catch {
      // Unreadable: every chat opens as if it had none.
    }
    const now = [...places];
    places.clear();
    for (const [key, place] of stored) if (!written.has(key)) places.set(key, place);
    for (const [key, place] of now) places.set(key, place);
    loaded = true;
    if (written.size > 0) scheduleSave();
    AppState.addEventListener("change", (state) => {
      if (state !== "active" && saveTimer) save();
    });
  }

  return {
    load(): Promise<void> {
      loading ??= readStored();
      return loading;
    },
    isLoaded: () => loaded,
    get: (key: string): ReadingPlace | null => places.get(key) ?? null,
    set(key: string, place: ReadingPlace | null): void {
      const previous = places.get(key);
      if (!place && !previous && (loaded || written.has(key))) return;
      if (previous && place && isSamePlace(previous, place)) return;
      written.add(key);
      places.delete(key);
      if (place) places.set(key, place);
      if (places.size > MAX_READING_PLACES) places.delete(places.keys().next().value!);
      scheduleSave();
    },
    resetForTest(): void {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      places.clear();
      written.clear();
      loading = null;
      loaded = false;
    },
  };
}
