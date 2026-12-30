import { expect, it } from "vitest";
import { soundsOf } from "@getpaseo/protocol/ypaseo/gloss/sounds";
import type { GetSoundsRequest } from "@getpaseo/protocol/ypaseo/speech";
import { createHostSounds, type SpeakingHost } from "./host-sounds";
import { createKnownVoices } from "./known-voices";
import type { KeptSound, SoundFiles } from "./sound-files-types";
import { createSoundStore } from "./sound-store";
import type { SpeechRequest } from "./types";

const slow = (text: string, serverId = "mac"): SpeechRequest => ({
  text,
  language: "de",
  speed: "slow",
  serverId,
});
const settled = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));
const heard = (sound: { bytes: Uint8Array } | null) =>
  sound && new TextDecoder().decode(sound.bytes);

interface FakeHost extends SpeakingHost {
  voice: string | null;
  /** Another voice speaks when somebody presses, and nothing is prepared. */
  standIn: string | null;
  slowly: Set<string>;
  isDown: boolean;
  pressed: string[];
  asked: GetSoundsRequest[];
}

/** A host whose sounds are its voice and the text. Those in `slowly` need another request. */
function fakeHost({
  serverId = "mac",
  voice = "siri" as string | null,
  preparesSounds = true,
} = {}) {
  const pressed: string[] = [];
  const asked: GetSoundsRequest[] = [];
  const say = (text: string): string => btoa(`${host.standIn ?? host.voice}: ${text}`);
  const host: FakeHost = {
    serverId,
    preparesSounds,
    voice,
    standIn: null,
    slowly: new Set<string>(),
    isDown: false,
    pressed,
    asked,
    async synthesizeSpeech({ text }) {
      if (host.isDown) throw new Error("offline");
      pressed.push(text);
      if (!host.voice) return { audio: null, mimeType: null };
      return { audio: say(text), mimeType: "audio/mp4", voice: host.standIn ?? host.voice };
    },
    async getSounds(request) {
      if (host.isDown) throw new Error("offline");
      asked.push(request);
      const sounds = request.sounds.flatMap(({ text }, index) =>
        host.slowly.delete(text) || host.standIn
          ? []
          : [{ index, audio: text === "mute" ? null : say(text), voice: host.voice! }],
      );
      return {
        voices: request.languages.map((language) => ({ language, voice: host.voice })),
        sounds,
      };
    },
  };
  return host;
}

function fakeFiles() {
  const list = new Map<string, KeptSound>();
  const bytes = new Map<string, Uint8Array>();
  const files: SoundFiles = {
    list: async () => [...list.values()],
    read: async (name) => bytes.get(name) ?? null,
    async write(sound, content) {
      list.set(sound.name, sound);
      bytes.set(sound.name, content);
    },
    async noteUse(sound) {
      list.set(sound.name, sound);
    },
    async remove(names) {
      for (const name of names) {
        list.delete(name);
        bytes.delete(name);
      }
    },
  };
  return files;
}

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => void values.set(key, value),
  };
}

function open({
  hosts = [fakeHost()] as SpeakingHost[],
  files = fakeFiles(),
  storage = fakeStorage(),
  now = Date.now,
} = {}) {
  const sounds = createHostSounds({
    hosts: () => hosts,
    store: createSoundStore({ files }),
    voices: createKnownVoices(storage),
    gatherMs: 1,
    now,
  });
  const want = (...texts: string[]) =>
    sounds.want({
      serverId: "mac",
      agentId: "chat",
      sounds: texts.map((text) => ({ text, language: "de", speed: "slow" })),
    });
  return { ...sounds, want, wantSounds: sounds.want, files, storage };
}

const texts = (request: GetSoundsRequest | undefined) => request?.sounds.map(({ text }) => text);

it("asks the next host when the first has no voice or fails", async () => {
  const silent = fakeHost({ voice: null });
  const broken = fakeHost({ serverId: "broken" });
  broken.isDown = true;
  const good = fakeHost({ serverId: "good" });
  expect(heard(await open({ hosts: [silent, broken, good] }).get(slow("Hallo")))).toBe(
    "siri: Hallo",
  );
  expect(silent.pressed).toEqual(["Hallo"]);
});

it("tells no voice from a host that failed", async () => {
  const silent = fakeHost({ voice: null });
  const broken = fakeHost({ serverId: "broken" });
  broken.isDown = true;
  expect(await open({ hosts: [] }).get(slow("a"))).toBeNull();
  expect(await open({ hosts: [silent] }).get(slow("a"))).toBeNull();
  await expect(open({ hosts: [silent, broken] }).get(slow("a"))).rejects.toThrow("offline");
});

it("fetches the cards of a reply in one request, and plays them without a connection", async () => {
  const host = fakeHost();
  const first = open({ hosts: [host] });
  first.wantSounds({
    serverId: "mac",
    agentId: "chat",
    sounds: soundsOf([{ text: "Der Zug", language: "de", words: ["Der", "Zug"] }]),
  });
  first.want("Hallo");
  await settled();
  expect(host.asked).toHaveLength(1);
  expect(host.asked[0]).toMatchObject({ agentId: "chat", languages: ["de"] });
  expect(texts(host.asked[0])).toEqual(["Der Zug", "Der", "Zug", "Hallo", "Der Zug"]);
  const later = open({ hosts: [], files: first.files, storage: first.storage });
  expect(heard(await later.get(slow("Zug")))).toBe("siri: Zug");
  expect(heard(await later.find(slow("Hallo", "another host")))).toBe("siri: Hallo");
  expect(await later.find(slow("Bus"))).toBeNull();
  expect(["Zug", "Bus"].map((text) => later.has(slow(text)))).toEqual([true, false]);
  expect(host.pressed).toEqual([]);
});

it("asks again only for what was not ready, and never for what the host cannot make", async () => {
  const host = fakeHost();
  host.slowly.add("b");
  const { want } = open({ hosts: [host] });
  want("a", "b", "mute");
  await settled();
  expect(host.asked.map(texts)).toEqual([["a", "b", "mute"], ["b"]]);
  want("a", "mute", "c");
  await settled();
  expect(host.asked.slice(2).map(texts)).toEqual([["c"]]);
});

it("stops asking when the cards are gone, and starts again with the next one", async () => {
  const host = fakeHost();
  host.isDown = true;
  const { want } = open({ hosts: [host] });
  const takeBack = want("a");
  await settled();
  takeBack();
  host.isDown = false;
  want("b");
  await settled();
  expect(host.asked.map(texts)).toEqual([["b"]]);
});

it("asks for the sounds again after the host's voice changed", async () => {
  const host = fakeHost();
  let time = 1_000_000;
  const { want, find } = open({ hosts: [host], now: () => time });
  want("a")();
  want("a");
  await settled();
  host.voice = "new";
  want("a");
  await settled();
  expect(host.asked).toHaveLength(1);
  time += 11 * 60_000;
  want("a");
  await settled();
  expect(host.asked.slice(1).map(texts)).toEqual([[], ["a"]]);
  expect(heard(await find(slow("a")))).toBe("new: a");
});

it("keeps what was pressed, but not from a voice that only stood in", async () => {
  const host = fakeHost();
  const { want, get, find } = open({ hosts: [host] });
  want("a");
  await settled();
  await get(slow("b"));
  await settled();
  expect(heard(await find(slow("b")))).toBe("siri: b");
  host.standIn = "anna";
  want("c");
  expect(heard(await get(slow("c")))).toBe("anna: c");
  await settled();
  expect(await find(slow("c"))).toBeNull();
  host.standIn = null;
  expect(heard(await get(slow("c")))).toBe("siri: c");
});

it("leaves a host alone that does not prepare sounds", async () => {
  const old = fakeHost({ preparesSounds: false });
  const { want, get } = open({ hosts: [old] });
  want("a");
  await settled();
  expect(old.asked).toEqual([]);
  expect(heard(await get(slow("a")))).toBe("siri: a");
});
