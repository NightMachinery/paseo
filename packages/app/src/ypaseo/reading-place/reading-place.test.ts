import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, expect, it, vi } from "vitest";
import { findPlace, isPlaceAbove } from "./find-row";
import { MAX_READING_PLACES } from "./place-store";
import {
  forgetReadingPlace,
  getReadingPlace,
  loadReadingPlaces,
  READING_PLACES_STORAGE_KEY,
  resetReadingPlacesForTest,
  setReadingPlace,
  type ReadingPlace,
} from "./store";

const place = (rowId: string, offset = 12, seq: number | null = null): ReadingPlace => ({
  rowId,
  offset,
  epoch: seq === null ? null : "e1",
  seq,
});
const row = (id: string, seq?: number, anchorSeq = seq) => ({
  id,
  ...(seq === undefined ? {} : { timelineCursor: { epoch: "e1", seq, anchorSeq: anchorSeq! } }),
});

beforeEach(async () => {
  resetReadingPlacesForTest();
  await AsyncStorage.clear();
});

it("finds the row itself, the one it folded into, or the one that covers its position", () => {
  const rows = [row("a", 3), row("b", 9, 5), row("c", 12, 11)];
  expect(findPlace(place("b", 40), rows)).toEqual({ rowId: "b", offset: 40 });
  expect(findPlace(place("x", 40), rows, new Map([["x", "a"]]))).toEqual({
    rowId: "a",
    offset: 0,
  });
  expect(findPlace(place("x", 40, 7), rows)).toEqual({ rowId: "b", offset: 0 });
  expect(findPlace(place("x", 40, 10), rows)).toEqual({ rowId: "c", offset: 0 });
  expect(findPlace(place("x", 40, 99), rows)).toBeNull();
});

it("tells a place in older history from one that is gone", () => {
  const rows = [row("optimistic"), row("b", 9, 5)];
  expect(findPlace(place("x", 40, 4), rows)).toBeNull();
  expect(isPlaceAbove(place("x", 40, 4), rows)).toBe(true);
  expect(isPlaceAbove(place("x", 40, 99), rows)).toBe(false);
  expect(isPlaceAbove({ ...place("x", 40, 4), epoch: "e0" }, rows)).toBe(false);
  expect(isPlaceAbove(place("x"), rows)).toBe(false);
});

it("keeps the places of the last run, except those of chats moved since", async () => {
  await AsyncStorage.setItem(
    READING_PLACES_STORAGE_KEY,
    JSON.stringify([
      ["h:old", place("old")],
      ["h:moved", place("before")],
      ["h:ended", place("before")],
    ]),
  );
  setReadingPlace("h:moved", place("after"));
  forgetReadingPlace("h", "ended");
  await loadReadingPlaces();
  expect(getReadingPlace("h:old")).toEqual(place("old"));
  expect(getReadingPlace("h:moved")).toEqual(place("after"));
  expect(getReadingPlace("h:ended")).toBeNull();
});

it("stores them, forgets the oldest, and starts afresh from broken storage", async () => {
  vi.useFakeTimers();
  await AsyncStorage.setItem(READING_PLACES_STORAGE_KEY, "{broken");
  await loadReadingPlaces();
  for (let index = 0; index <= MAX_READING_PLACES; index += 1) {
    setReadingPlace(`h:${index}`, place(`row-${index}`));
  }
  expect(getReadingPlace("h:0")).toBeNull();
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  const stored = JSON.parse((await AsyncStorage.getItem(READING_PLACES_STORAGE_KEY))!);
  expect(stored).toHaveLength(MAX_READING_PLACES);
  expect(stored.at(-1)).toEqual([`h:${MAX_READING_PLACES}`, place(`row-${MAX_READING_PLACES}`)]);
});
