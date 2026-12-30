// YPaseo fork: see YPASEO.md. Sounds kept in the browser's IndexedDB. Their sizes stand apart from
// their bytes, so that listing them does not load them all.
import type { KeptSound, SoundFiles } from "./sound-files-types";

export type * from "./sound-files-types";

const LIST = "list";
const BYTES = "bytes";

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(LIST, { keyPath: "name" });
      request.result.createObjectStore(BYTES);
    };
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

export function createSoundFiles(databaseName = "ypaseo-sounds"): SoundFiles {
  let database: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    database ??= openDatabase(databaseName).then((opened) => {
      // The browser closes it when the user clears the site's data.
      opened.addEventListener("close", () => (database = null));
      return opened;
    });
    database.catch(() => (database = null));
    return database;
  }

  /** What `body` asked for last, once everything it did is stored. */
  async function transact<T>(
    mode: IDBTransactionMode,
    body: (list: IDBObjectStore, bytes: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const transaction = (await open()).transaction([LIST, BYTES], mode);
    const request = body(transaction.objectStore(LIST), transaction.objectStore(BYTES));
    return new Promise((resolve, reject) => {
      transaction.addEventListener("complete", () => resolve(request.result));
      transaction.addEventListener("abort", () => reject(transaction.error));
    });
  }

  return {
    list: () => transact<KeptSound[]>("readonly", (list) => list.getAll()),
    read: async (name) =>
      (await transact<Uint8Array | undefined>("readonly", (_, bytes) => bytes.get(name))) ?? null,
    async write(sound, content) {
      await transact("readwrite", (list, bytes) => {
        list.put(sound);
        return bytes.put(content, sound.name);
      });
    },
    async noteUse(sound) {
      await transact("readwrite", (list) => list.put(sound));
    },
    async remove(names) {
      await transact("readwrite", (list, bytes) => {
        for (const name of names) bytes.delete(name);
        return names.map((name) => list.delete(name)).at(-1)!;
      });
    },
  };
}
