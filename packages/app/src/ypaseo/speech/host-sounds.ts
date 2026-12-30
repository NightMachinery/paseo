// YPaseo fork: see YPASEO.md. Sounds made by a host. The host reads the text into a sound file
// (packages/server/src/ypaseo/speech.ts); this device keeps it (sound-store.ts) and plays it. A press
// asks the chat's host first, then any other connected host that can.
import { Buffer } from "buffer";
import {
  MAX_SOUNDS,
  type GetSoundsRequest,
  type ReadySounds,
  type SoundText,
  type SynthesizedSpeech,
  type SynthesizeSpeechRequest,
} from "@getpaseo/protocol/ypaseo/speech";
import { getHostRuntimeStore, isHostRuntimeConnected } from "@/runtime/host-runtime";
import { knownVoices, type KnownVoices } from "./known-voices";
import { soundStore, type SoundStore } from "./sound-store";
import type { SpeechRequest } from "./types";

const MIME_TYPE = "audio/mp4";
/** Cards appear together, and one request serves them all. */
const GATHER_MS = 100;
/** After an answer without any sound, or none at all. A new wish does not wait for it. */
const PAUSE_MS = 30_000;
/** The host is asked this often whether its voice is still the same, and learns that the chat is
 * still being read. */
const VOICE_IS_FRESH_MS = 10 * 60_000;
/** Storing them must not hold up the page. */
const STORED_AT_ONCE = 8;
/** What the host cannot make, or this device cannot keep, is not fetched again for this long. */
const SKIP_MS = 10 * 60_000;

export interface Sound {
  bytes: Uint8Array;
  mimeType: string;
}

export interface SpeakingHost {
  serverId: string;
  /** Whether it answers `getSounds`. */
  preparesSounds: boolean;
  synthesizeSpeech(request: SynthesizeSpeechRequest): Promise<SynthesizedSpeech>;
  getSounds(request: GetSoundsRequest): Promise<ReadySounds>;
}

/** The sounds of something on screen. */
export interface SoundWish {
  serverId?: string;
  agentId?: string;
  sounds: readonly SoundText[];
}

/** The language is not part of it: the same voice says the same text in the same way. */
const keyOf = (voice: string, { text, speed }: SoundText) => JSON.stringify([voice, speed, text]);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const bytesOf = (audio: string) => new Uint8Array(Buffer.from(audio, "base64"));

export function createHostSounds({
  hosts,
  store,
  voices,
  gatherMs = GATHER_MS,
  now = Date.now,
}: {
  /** The connected hosts that can speak, the one to ask first at the front. */
  hosts: (serverId: string | undefined) => SpeakingHost[];
  store: SoundStore;
  voices: KnownVoices;
  gatherMs?: number;
  now?: () => number;
}) {
  const inFlight = new Map<string, Promise<Sound | null>>();
  const wishes = new Set<SoundWish>();
  /** One for each host that is being asked. */
  const fetching = new Map<string | undefined, { isNew: boolean; wake: () => void }>();
  const skipUntil = new Map<string, number>();
  const askedAt = new Map<string, number>();

  /** Only a sound of the voice that is right now: another one may have stood in for it. */
  async function keep(
    host: SpeakingHost,
    asked: SoundText,
    voice: string | undefined,
    bytes: Uint8Array,
  ) {
    if (!voice || voices.of(host.serverId, asked.language) !== voice) return;
    await store.write(keyOf(voice, asked), bytes);
  }

  const load = async () => void (await Promise.all([voices.load(), store.load()]));

  /** Whether the sound is on this device. Always false before `load`. */
  const has = (request: SpeechRequest) =>
    voices
      .for(request.serverId, request.language)
      .some((voice) => store.has(keyOf(voice, request)));

  /** The sound if it is on this device. */
  async function find(request: SpeechRequest): Promise<Sound | null> {
    await voices.load();
    for (const voice of voices.for(request.serverId, request.language)) {
      const bytes = await store.read(keyOf(voice, request));
      if (bytes) return { bytes, mimeType: MIME_TYPE };
    }
    return null;
  }

  async function ask(request: SpeechRequest): Promise<Sound | null> {
    const { text, language, speed, serverId, agentId } = request;
    let failure: unknown;
    for (const host of hosts(serverId)) {
      try {
        const made = await host.synthesizeSpeech({ text, language, speed, agentId });
        if (made.audio === null) continue;
        const bytes = bytesOf(made.audio);
        void keep(host, request, made.voice, bytes).catch(() => {});
        return { bytes, mimeType: made.mimeType ?? MIME_TYPE };
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return null;
  }

  /** The sound, or null when no connected host has a voice for the language. */
  async function get(request: SpeechRequest): Promise<Sound | null> {
    const key = JSON.stringify([request.serverId, request.language, request.speed, request.text]);
    const pending = inFlight.get(key) ?? find(request).then((sound) => sound ?? ask(request));
    inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      inFlight.delete(key);
    }
  }

  /** What one chat still needs from its host; null for nothing. */
  function requestFor(host: SpeakingHost, chat: readonly SoundWish[]): GetSoundsRequest | null {
    const { agentId } = chat[0]!;
    const wanted = chat.flatMap(({ sounds }) => sounds);
    const missing = new Map<string, SoundText>();
    // Every card slowly before any at natural speed.
    for (const speed of ["slow", "natural"] as const) {
      for (const sound of wanted) {
        if (sound.speed !== speed) continue;
        const key = keyOf(voices.of(host.serverId, sound.language) ?? "", sound);
        if (store.has(key) || now() < (skipUntil.get(key) ?? 0)) continue;
        missing.set(key, sound);
      }
    }
    const languages = [...new Set(wanted.map(({ language }) => language))];
    const isFresh = languages.every(
      (language) =>
        now() - (askedAt.get(chatKey(host, agentId, language)) ?? 0) < VOICE_IS_FRESH_MS,
    );
    if (missing.size === 0 && isFresh) return null;
    return { agentId, languages, sounds: [...missing.values()].slice(0, MAX_SOUNDS) };
  }

  const chatKey = (host: SpeakingHost, agentId: string | undefined, language: string) =>
    JSON.stringify([host.serverId, agentId, language]);

  async function takeIn(host: SpeakingHost, asked: GetSoundsRequest, answer: ReadySounds) {
    voices.learn(host.serverId, answer.voices);
    for (const language of asked.languages) {
      askedAt.set(chatKey(host, asked.agentId, language), now());
    }
    for (const [position, { index, audio, voice }] of answer.sounds.entries()) {
      if (position % STORED_AT_ONCE === STORED_AT_ONCE - 1) await pause(0);
      const sound = asked.sounds[index];
      if (!sound) continue;
      if (audio) await keep(host, sound, voice, bytesOf(audio)).catch(() => {});
      const key = keyOf(voices.of(host.serverId, sound.language) ?? "", sound);
      if (!store.has(key)) skipUntil.set(key, now() + SKIP_MS);
    }
  }

  /** One request, for one chat. */
  async function fetchSome(serverId: string | undefined): Promise<"more" | "nothing" | "later"> {
    const host = hosts(serverId).find(({ preparesSounds }) => preparesSounds);
    if (!host) return "nothing";
    await load();
    const chats = new Map<string | undefined, SoundWish[]>();
    for (const wish of wishes) {
      if (wish.serverId !== serverId) continue;
      chats.set(wish.agentId, [...(chats.get(wish.agentId) ?? []), wish]);
    }
    for (const chat of chats.values()) {
      const request = requestFor(host, chat);
      if (!request) continue;
      const answer = await host.getSounds(request);
      await takeIn(host, request, answer);
      return answer.sounds.length === 0 && request.sounds.length > 0 ? "later" : "more";
    }
    return "nothing";
  }

  async function fetchAll(serverId: string | undefined) {
    const run = { isNew: true, wake: () => {} };
    fetching.set(serverId, run);
    while (run.isNew) {
      run.isNew = false;
      await pause(gatherMs);
      let state: Awaited<ReturnType<typeof fetchSome>>;
      do state = await fetchSome(serverId).catch(() => "later" as const);
      while (state === "more");
      if (state === "nothing" || run.isNew) continue;
      const woken = new Promise<void>((resolve) => (run.wake = resolve));
      await Promise.race([woken, pause(PAUSE_MS)]);
      run.isNew = true;
    }
    fetching.delete(serverId);
  }

  return {
    load,
    has,
    find,
    get,
    /** Fetches what is missing here, until the returned function takes the wish back. */
    want(wish: SoundWish): () => void {
      wishes.add(wish);
      const running = fetching.get(wish.serverId);
      if (running) {
        running.isNew = true;
        running.wake();
      } else void fetchAll(wish.serverId);
      return () => wishes.delete(wish);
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
    const features = client.getLastServerInfoMessage()?.features;
    if (!features?.hostSpeech) return [];
    return [
      {
        serverId: id,
        preparesSounds: features.preparedSounds === true,
        synthesizeSpeech: (request) => client.synthesizeSpeech(request),
        getSounds: (request) => client.getSounds(request),
      },
    ];
  });
}

export const hostSounds = createHostSounds({
  hosts: connectedSpeakingHosts,
  store: soundStore,
  voices: knownVoices,
});
