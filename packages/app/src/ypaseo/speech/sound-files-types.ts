// YPaseo fork: see YPASEO.md.
export interface KeptSound {
  name: string;
  size: number;
  /** When it was last played or fetched. */
  usedAt: number;
}

/** Where a device keeps sounds (sound-store.ts). What was written is there whole or not at all. */
export interface SoundFiles {
  list(): Promise<KeptSound[]>;
  read(name: string): Promise<Uint8Array | null>;
  write(sound: KeptSound, bytes: Uint8Array): Promise<void>;
  noteUse(sound: KeptSound): Promise<void>;
  remove(names: readonly string[]): Promise<void>;
}
