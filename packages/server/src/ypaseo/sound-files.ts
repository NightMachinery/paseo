// YPaseo fork: see YPASEO.md. The sounds this host made, kept on disk up to a size. Those unused for
// longest make room. A file's time says when it was last used, so nothing else needs to be stored.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, utimes } from "node:fs/promises";
import { join } from "node:path";

const SOUND = ".m4a";
const UNFINISHED = ".part";

export interface SoundFiles {
  /** Finds what is there. Needed before {@link SoundFiles.has}, and cheap to repeat. */
  load(): Promise<void>;
  has(key: string): boolean;
  read(key: string): Promise<Buffer | null>;
  write(key: string, sound: Buffer): Promise<void>;
}

const nameOf = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 40);

export function createSoundFiles({
  directory,
  maxBytes,
}: {
  directory: string;
  maxBytes: number;
}): SoundFiles {
  /** Sizes by file name, the one unused for longest first. */
  const sizes = new Map<string, number>();
  let bytes = 0;
  let loading: Promise<void> | null = null;

  function forget(name: string) {
    bytes -= sizes.get(name) ?? 0;
    sizes.delete(name);
  }

  function note(name: string, size: number) {
    forget(name);
    sizes.set(name, size);
    bytes += size;
  }

  async function makeRoom() {
    for (const name of sizes.keys()) {
      if (bytes <= maxBytes) break;
      forget(name);
      await rm(join(directory, name + SOUND), { force: true });
    }
  }

  async function find() {
    await mkdir(directory, { recursive: true });
    const files = await readdir(directory);
    const unfinished = files.filter((file) => file.endsWith(UNFINISHED));
    await Promise.all(unfinished.map((file) => rm(join(directory, file), { force: true })));
    const found = await Promise.all(
      files
        .filter((file) => file.endsWith(SOUND))
        .map(async (file) => {
          const { size, mtimeMs } = await stat(join(directory, file));
          return { name: file.slice(0, -SOUND.length), size, usedAt: mtimeMs };
        }),
    );
    for (const { name, size } of found.toSorted((a, b) => a.usedAt - b.usedAt)) note(name, size);
    await makeRoom();
  }

  const load = () =>
    (loading ??= find().catch((error) => {
      loading = null;
      throw error;
    }));

  return {
    load,
    has: (key) => sizes.has(nameOf(key)),
    async read(key) {
      await load();
      const name = nameOf(key);
      const size = sizes.get(name);
      if (size === undefined) return null;
      const path = join(directory, name + SOUND);
      try {
        const sound = await readFile(path);
        note(name, size);
        const now = new Date();
        await utimes(path, now, now).catch(() => {});
        return sound;
      } catch {
        // Somebody emptied the folder.
        forget(name);
        return null;
      }
    },
    async write(key, sound) {
      await load();
      const name = nameOf(key);
      const unfinished = join(directory, `${name}-${randomUUID()}${UNFINISHED}`);
      await mkdir(directory, { recursive: true });
      try {
        const file = await open(unfinished, "w");
        try {
          await file.writeFile(sound);
          await file.sync();
        } finally {
          await file.close();
        }
        // Only a whole sound gets the name that is looked up.
        await rename(unfinished, join(directory, name + SOUND));
      } catch (error) {
        await rm(unfinished, { force: true });
        throw error;
      }
      note(name, sound.length);
      await makeRoom();
    },
  };
}
