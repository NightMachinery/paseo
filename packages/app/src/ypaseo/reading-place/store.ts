// YPaseo fork: see YPASEO.md ("Reading place"). Where the reader stood in each chat they scrolled
// away from the end of. A chat that is not on screen unmounts (on a phone at once, elsewhere after
// a while), so its scroll position has to live outside it. Kept in memory for the next visit, and
// in AsyncStorage because a phone ends the app while it is in the background.
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";

export const READING_PLACES_STORAGE_KEY = "ypaseo.reading-places";
/** The oldest are forgotten; those chats open at their end. */
export const MAX_READING_PLACES = 200;
const SAVE_DELAY_MS = 500;

/** The row under the top of the viewport, and how far of it is above the top. */
export interface RowPlace {
  rowId: string;
  offset: number;
}

export interface ReadingPlace extends RowPlace {
  /** The row's position in the agent's timeline, which finds it again when it is not loaded. */
  epoch: string | null;
  seq: number | null;
}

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

const places = new Map<string, ReadingPlace>();
/** Chats written to since the app started: what is stored for them is older. */
const written = new Set<string>();
let loading: Promise<void> | null = null;
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const readingPlaceKey = (serverId: string, agentId: string) => `${serverId}:${agentId}`;

function save(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  void AsyncStorage.setItem(READING_PLACES_STORAGE_KEY, JSON.stringify([...places])).catch(
    () => {},
  );
}

function scheduleSave(): void {
  // Until the stored places are read, saving would lose them.
  if (loaded && !saveTimer) saveTimer = setTimeout(save, SAVE_DELAY_MS);
}

async function readStored(): Promise<void> {
  let stored: [string, ReadingPlace][] = [];
  try {
    const text = await AsyncStorage.getItem(READING_PLACES_STORAGE_KEY);
    const parsed = placesSchema.safeParse(text ? JSON.parse(text) : []);
    if (parsed.success) stored = parsed.data;
  } catch {
    // Unreadable: every chat opens at its end.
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

/** Resolves once the places of the last run are known. */
export function loadReadingPlaces(): Promise<void> {
  loading ??= readStored();
  return loading;
}

export const areReadingPlacesLoaded = () => loaded;

export function getReadingPlace(key: string): ReadingPlace | null {
  return places.get(key) ?? null;
}

/** Null when the chat stands at its end: it opens there, and follows it. */
export function setReadingPlace(key: string, place: ReadingPlace | null): void {
  const previous = places.get(key);
  if (!place && !previous && (loaded || written.has(key))) return;
  if (previous && place?.rowId === previous.rowId && place.offset === previous.offset) return;
  written.add(key);
  places.delete(key);
  if (place) places.set(key, place);
  if (places.size > MAX_READING_PLACES) places.delete(places.keys().next().value!);
  scheduleSave();
}

/** For a way into a chat that is about its newest message, such as a notification. */
export function forgetReadingPlace(serverId: string, agentId: string): void {
  setReadingPlace(readingPlaceKey(serverId, agentId), null);
}

export function resetReadingPlacesForTest(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  places.clear();
  written.clear();
  loading = null;
  loaded = false;
}
