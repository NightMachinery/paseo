import { expect, it } from "vitest";
import { createHostSounds, type SpeakingHost } from "./host-sounds";
import type { SpeechRequest } from "./types";

const slow = (text: string): SpeechRequest => ({ text, language: "de", speed: "slow" });

/** A host whose sound is the text itself, once `answer` lets it. */
function fakeHost({ held = false, answer = (text: string): string | null => text } = {}) {
  const asked: string[] = [];
  const holds: (() => void)[] = [];
  const host: SpeakingHost = {
    async synthesizeSpeech({ text, background }) {
      asked.push(background ? `${text} (background)` : text);
      if (held) await new Promise<void>((resolve) => holds.push(resolve));
      const spoken = answer(text);
      return spoken === null
        ? { audio: null, mimeType: null }
        : { audio: btoa(spoken), mimeType: "audio/mp4" };
    },
  };
  return { host, asked, release: () => holds.shift()?.() };
}

const heard = (sound: { bytes: Uint8Array } | null) =>
  sound && new TextDecoder().decode(sound.bytes);
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

it("asks the next host when the first has no voice or fails", async () => {
  const silent = fakeHost({ answer: () => null });
  const broken = fakeHost({
    answer: () => {
      throw new Error("offline");
    },
  });
  const good = fakeHost();
  const sounds = createHostSounds({ hosts: () => [silent.host, broken.host, good.host] });
  expect(heard(await sounds.get(slow("Hallo")))).toBe("Hallo");
  expect(silent.asked).toEqual(["Hallo"]);
});

it("tells no voice from a failure", async () => {
  const silent = fakeHost({ answer: () => null }).host;
  const broken = fakeHost({
    answer: () => {
      throw new Error("offline");
    },
  }).host;
  expect(await createHostSounds({ hosts: () => [] }).get(slow("a"))).toBeNull();
  expect(await createHostSounds({ hosts: () => [silent] }).get(slow("a"))).toBeNull();
  await expect(createHostSounds({ hosts: () => [silent, broken] }).get(slow("a"))).rejects.toThrow(
    "offline",
  );
});

it("fetches a sound once, until the cache drops the one unused for longest", async () => {
  const { host, asked } = fakeHost();
  const sounds = createHostSounds({ hosts: () => [host], cacheBytes: 10 });
  await Promise.all([sounds.get(slow("eins1")), sounds.get(slow("eins1"))]);
  for (const text of ["zwei2", "eins1", "drei3", "eins1", "zwei2"]) await sounds.get(slow(text));
  expect(asked).toEqual(["eins1", "zwei2", "drei3", "zwei2"]);
});

it("preloads one at a time, drops what scrolled away, and lets a press go ahead", async () => {
  const { host, asked, release } = fakeHost({ held: true });
  const sounds = createHostSounds({ hosts: () => [host] });
  sounds.preload(slow("one"));
  const cancel = sounds.preload(slow("two"));
  sounds.preload(slow("three"));
  await settled();
  expect(asked).toEqual(["one (background)"]);
  cancel();
  const pressed = sounds.get(slow("one"));
  await settled();
  expect(asked).toEqual(["one (background)", "one"]);
  release();
  release();
  expect(heard(await pressed)).toBe("one");
  await settled();
  expect(asked.at(-1)).toBe("three (background)");
  release();
  await settled();
  sounds.preload(slow("three"));
  await settled();
  expect(asked).toHaveLength(3);
});
