// YPaseo fork: see YPASEO.md ("Reading place"). Where the reader stood in each chat they scrolled
// away from the end of. A chat that is not on screen unmounts (on a phone at once, elsewhere after
// a while), so its scroll position has to live outside it. Kept in memory for the next visit, and
// in AsyncStorage because a phone ends the app while it is in the background.
import { createPlaceStore } from "./place-store";

export const READING_PLACES_STORAGE_KEY = "ypaseo.reading-places";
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

const places = createPlaceStore(READING_PLACES_STORAGE_KEY);

export const readingPlaceKey = (serverId: string, agentId: string) => `${serverId}:${agentId}`;

/** Resolves once the places of the last run are known. */
export const loadReadingPlaces = places.load;
export const areReadingPlacesLoaded = places.isLoaded;
export const getReadingPlace = places.get;
/** Null when the chat stands at its end: it opens there, and follows it. */
export const setReadingPlace = places.set;
export const resetReadingPlacesForTest = places.resetForTest;

/** For a way into a chat that is about its newest message, such as a notification. */
export function forgetReadingPlace(serverId: string, agentId: string): void {
  setReadingPlace(readingPlaceKey(serverId, agentId), null);
}
