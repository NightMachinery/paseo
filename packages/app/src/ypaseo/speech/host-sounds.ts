// YPaseo fork: see YPASEO.md. Sounds made by a host for a device without a good voice of its own.
// The host reads the text into a sound file (packages/server/src/ypaseo/speech.ts); this device
// plays it. The chat's host is asked first, then any other connected host that can.
import { Buffer } from "buffer";
import type { SynthesizedSpeech, SynthesizeSpeechRequest } from "@getpaseo/protocol/ypaseo/speech";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import type { SpeechRequest } from "./types";

const CACHE_BYTES = 8 * 1024 * 1024;

export interface Sound {
  bytes: Uint8Array;
  mimeType: string;
}

export interface SpeakingHost {
  synthesizeSpeech(request: SynthesizeSpeechRequest): Promise<SynthesizedSpeech>;
}

const keyOf = ({ text, language, speed }: SpeechRequest) => JSON.stringify([language, speed, text]);

export function createHostSounds({
  hosts,
  cacheBytes = CACHE_BYTES,
}: {
  /** The connected hosts that can speak, the one to ask first at the front. */
  hosts: (serverId: string | undefined) => SpeakingHost[];
  cacheBytes?: number;
}) {
  const cache = new Map<string, Sound>();
  const inFlight = new Map<string, Promise<Sound | null>>();
  const wishes = new Set<SpeechRequest>();
  let cachedBytes = 0;
  let preloading = false;

  function remember(key: string, sound: Sound) {
    const before = cache.get(key);
    if (before) cachedBytes -= before.bytes.length;
    cache.delete(key);
    cache.set(key, sound);
    cachedBytes += sound.bytes.length;
    for (const [oldest, { bytes }] of cache) {
      if (cachedBytes <= cacheBytes) break;
      cache.delete(oldest);
      cachedBytes -= bytes.length;
    }
  }

  async function ask(request: SpeechRequest, background: boolean): Promise<Sound | null> {
    const { text, language, speed, serverId } = request;
    let failure: unknown;
    for (const host of hosts(serverId)) {
      try {
        const made = await host.synthesizeSpeech({ text, language, speed, background });
        if (made.audio === null) continue;
        const sound = {
          bytes: new Uint8Array(Buffer.from(made.audio, "base64")),
          mimeType: made.mimeType ?? "audio/mp4",
        };
        remember(keyOf(request), sound);
        return sound;
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return null;
  }

  /** The sound, or null when no connected host has a voice for the language. */
  async function get(request: SpeechRequest, background = false): Promise<Sound | null> {
    const key = keyOf(request);
    const cached = cache.get(key);
    if (cached) {
      remember(key, cached);
      return cached;
    }
    // A press does not wait in the background's line: the host merges the two and puts it first.
    const flight = `${background}${key}`;
    const pending = inFlight.get(flight) ?? ask(request, background);
    inFlight.set(flight, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(flight);
    }
  }

  async function preloadNext() {
    if (preloading) return;
    preloading = true;
    for (const wish of wishes) {
      wishes.delete(wish);
      // A press says what went wrong. Nobody asked for this one.
      await get(wish, true).catch(() => null);
    }
    preloading = false;
  }

  return {
    get,
    /** Fetches one at a time, in order. The returned function drops a wish not yet begun. */
    preload(request: SpeechRequest): () => void {
      if (cache.has(keyOf(request))) return () => {};
      wishes.add(request);
      void preloadNext();
      return () => wishes.delete(request);
    },
  };
}

function connectedSpeakingHosts(serverId: string | undefined): SpeakingHost[] {
  const store = getHostRuntimeStore();
  const ids = store.getHosts().map((host) => host.serverId);
  const first = ids.filter((id) => id === serverId);
  return [...first, ...ids.filter((id) => id !== serverId)].flatMap((id) => {
    const snapshot = store.getSnapshot(id);
    const client = snapshot?.client;
    if (!client || !isHostRuntimeConnected(snapshot)) return [];
    return client.getLastServerInfoMessage()?.features?.hostSpeech ? [client] : [];
  });
}

export const hostSounds = createHostSounds({ hosts: connectedSpeakingHosts });
