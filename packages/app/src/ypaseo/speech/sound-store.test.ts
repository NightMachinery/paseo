import { indexedDB as fakeIndexedDb } from "fake-indexeddb";
import { expect, it } from "vitest";
import { createSoundFiles } from "./sound-files.web";
import { createSoundStore } from "./sound-store";

globalThis.indexedDB = fakeIndexedDb;

let time = 1;
const open = (database: string, maxBytes = 10) =>
  createSoundStore({ files: createSoundFiles(database), maxBytes, now: () => time++ });
const sound = (text: string) => new TextEncoder().encode(text);
const read = async (store: ReturnType<typeof open>, key: string) => {
  const bytes = await store.read(key);
  return bytes && new TextDecoder().decode(bytes);
};

it("keeps sounds beyond a restart, and drops what was unused for longest", async () => {
  const store = open("lru");
  await store.write("one", sound("11111"));
  await store.write("two", sound("22222"));
  expect(await read(store, "one")).toBe("11111");
  const later = open("lru");
  await later.write("three", sound("33333"));
  expect(await read(later, "one")).toBe("11111");
  expect(await read(later, "two")).toBeNull();
  expect(["one", "two", "three"].map((key) => later.has(key))).toEqual([true, false, true]);
});

it("finds what another window has kept since", async () => {
  const [here, there] = [open("windows"), open("windows")];
  await here.load();
  await there.write("a", sound("a"));
  expect(here.has("a")).toBe(false);
  expect(await read(here, "a")).toBe("a");
  expect(here.has("a")).toBe(true);
});

it("counts a sound written twice once", async () => {
  const store = open("twice");
  await store.write("a", sound("12345"));
  await store.write("a", sound("12345"));
  await store.write("b", sound("12345"));
  expect(["a", "b"].map((key) => store.has(key))).toEqual([true, true]);
});

it("works without storage: nothing is found, and writing says so", async () => {
  const store = createSoundStore({
    files: {
      list: () => Promise.reject(new Error("no storage")),
      read: () => Promise.reject(new Error("no storage")),
      write: () => Promise.reject(new Error("no storage")),
      noteUse: () => Promise.reject(new Error("no storage")),
      remove: () => Promise.reject(new Error("no storage")),
    },
  });
  await store.load();
  expect(await store.read("a")).toBeNull();
  await expect(store.write("a", sound("a"))).rejects.toThrow("no storage");
  expect(store.has("a")).toBe(false);
});
