// YPaseo fork: see YPASEO.md. The sounds of the cards on this device, so that a press is heard at
// once and without a connection. Those unused for longest make room for new ones.
import { createSoundFiles, type KeptSound, type SoundFiles } from "./sound-files";

const MAX_BYTES = 100_000_000;

/** 106 bits of the key (cyrb53, twice): short enough for a file name, and tells nothing. */
function nameOf(key: string): string {
  return hash(key, 0) + hash(key, 1);
}

function hash(text: string, seed: number): string {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, "0");
}

export interface SoundStore {
  /** Finds what is there. Needed before {@link SoundStore.has}, and cheap to repeat. */
  load(): Promise<void>;
  has(key: string): boolean;
  read(key: string): Promise<Uint8Array | null>;
  /** Rejects when the device does not take it. */
  write(key: string, bytes: Uint8Array): Promise<void>;
}

export function createSoundStore({
  files,
  maxBytes = MAX_BYTES,
  now = Date.now,
}: {
  files: SoundFiles;
  maxBytes?: number;
  now?: () => number;
}): SoundStore {
  /** The one unused for longest first. */
  const kept = new Map<string, KeptSound>();
  let bytes = 0;
  let loading: Promise<void> | null = null;

  function forget(name: string) {
    bytes -= kept.get(name)?.size ?? 0;
    kept.delete(name);
  }

  function note(sound: KeptSound) {
    forget(sound.name);
    kept.set(sound.name, sound);
    bytes += sound.size;
  }

  async function makeRoom() {
    const old: string[] = [];
    for (const name of kept.keys()) {
      if (bytes <= maxBytes) break;
      forget(name);
      old.push(name);
    }
    if (old.length > 0) await files.remove(old);
  }

  async function find() {
    // A device that cannot say what it has starts with nothing.
    const found = await files.list().catch(() => []);
    for (const sound of [...found].sort((a, b) => a.usedAt - b.usedAt)) note(sound);
    await makeRoom().catch(() => {});
  }

  const load = () => (loading ??= find());

  return {
    load,
    has: (key) => kept.has(nameOf(key)),
    async read(key) {
      await load();
      const name = nameOf(key);
      // Asks for unknown ones too: another window may have fetched it.
      const sound = await files.read(name).catch(() => null);
      if (!sound) {
        forget(name);
        return null;
      }
      const used = { name, size: sound.length, usedAt: now() };
      note(used);
      void files.noteUse(used).catch(() => {});
      return sound;
    },
    async write(key, sound) {
      await load();
      const written = { name: nameOf(key), size: sound.length, usedAt: now() };
      await files.write(written, sound);
      note(written);
      await makeRoom().catch(() => {});
    },
  };
}

export const soundStore = createSoundStore({ files: createSoundFiles() });
