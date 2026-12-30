// YPaseo fork: see YPASEO.md. Sounds kept as files. They are in the cache folder, which Android
// leaves out of its backup and may empty when space runs out: they are only fetched again then.
import { Directory, File, Paths } from "expo-file-system";
import { readDirectoryAsync } from "expo-file-system/legacy";
import { z } from "zod";
import type { KeptSound, SoundFiles } from "./sound-files-types";

const SOUND = ".m4a";
const UNFINISHED = ".part";
const LIST = "list.json";
/** The list is written after things have calmed down. What it lacks is found in the folder. */
const SAVE_DELAY_MS = 3000;

const listSchema = z.array(z.tuple([z.string(), z.number(), z.number()]));

export function createSoundFiles(folderName = "ypaseo-sounds"): SoundFiles {
  const folder = new Directory(Paths.cache, folderName);
  const kept = new Map<string, KeptSound>();
  let saving: ReturnType<typeof setTimeout> | undefined;

  /** Under its own name only once it is whole. */
  function writeWhole(name: string, content: string | Uint8Array) {
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    const unfinished = new File(folder, name + UNFINISHED);
    unfinished.write(content);
    unfinished.moveSync(new File(folder, name), { overwrite: true });
  }

  function save() {
    saving ??= setTimeout(() => {
      saving = undefined;
      const list = Array.from(kept.values(), ({ name, size, usedAt }) => [name, size, usedAt]);
      try {
        writeWhole(LIST, JSON.stringify(list));
      } catch {
        // The sizes and the order of use are found again as far as possible.
      }
    }, SAVE_DELAY_MS);
  }

  async function readList(): Promise<Map<string, KeptSound>> {
    try {
      const list = listSchema.parse(JSON.parse(await new File(folder, LIST).text()));
      return new Map(list.map(([name, size, usedAt]) => [name, { name, size, usedAt }]));
    } catch {
      return new Map();
    }
  }

  function forget(names: readonly string[]) {
    for (const name of names) kept.delete(name);
    save();
  }

  return {
    async list() {
      if (!folder.exists) return [];
      const listed = await readList();
      for (const file of await readDirectoryAsync(folder.uri)) {
        const name = file.slice(0, -SOUND.length);
        if (file.endsWith(UNFINISHED)) new File(folder, file).delete();
        if (!file.endsWith(SOUND)) continue;
        const size = listed.get(name)?.size ?? new File(folder, file).size;
        kept.set(name, { name, size, usedAt: listed.get(name)?.usedAt ?? 0 });
      }
      return [...kept.values()];
    },
    async read(name) {
      const file = new File(folder, name + SOUND);
      return file.exists ? file.bytes() : null;
    },
    async write(sound, bytes) {
      writeWhole(sound.name + SOUND, bytes);
      kept.set(sound.name, sound);
      save();
    },
    async noteUse(sound) {
      kept.set(sound.name, sound);
      save();
    },
    async remove(names) {
      for (const name of names) {
        const file = new File(folder, name + SOUND);
        if (file.exists) file.delete();
      }
      forget(names);
    },
  };
}
