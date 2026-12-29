import { writeFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createHostSpeech, parseVoices, pickVoice, withoutSpeechCommands } from "./speech.js";
import type { SiriText } from "./siri-voice.js";

const VOICES = `Albert              en_US    # Hello! My name is Albert.
Anna                de_DE    # Hallo! Ich heiße Anna.
Anna (Premium)      de_DE    # Hallo! Ich heiße Anna.
Daniel              en_GB    # Hello! My name is Daniel.
Eddy (German (Germany)) de_DE    # Hallo! Ich heiße Eddy.
Samantha (Enhanced) en_US    # Hello! My name is Samantha.
Sinji               zh_HK    # 你好！我叫善怡。
Tingting            zh_CN    # 你好！我叫婷婷。
`;

/** A `say` that writes its input as the sound, and ends when told to. */
function fakeSay({ held = false } = {}) {
  const spoken: { text: string; args: string[] }[] = [];
  const holds: (() => void)[] = [];
  let lists = 0;
  return {
    spoken,
    lists: () => lists,
    release: () => holds.shift()?.(),
    async run(args: string[], input: string) {
      if (args[1] === "?") {
        lists += 1;
        return VOICES;
      }
      spoken.push({ text: input, args });
      if (held) await new Promise<void>((resolve) => holds.push(resolve));
      await writeFile(args[args.indexOf("-o") + 1]!, input);
      return "";
    },
  };
}

const slow = (text: string, background?: boolean) =>
  ({ text, language: "de", speed: "slow", background }) as const;
const soundOf = ({ audio }: { audio: string | null }) =>
  audio === null ? null : Buffer.from(audio, "base64").toString();
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

it("picks the best voice of the language, in its region when the tag names one", () => {
  const voices = parseVoices(VOICES);
  const pick = (tag: string) => pickVoice(voices, tag)?.name;
  expect(pick("de")).toBe("Anna (Premium)");
  expect(pick("de-AT")).toBe("Anna (Premium)");
  expect(pick("en")).toBe("Samantha (Enhanced)");
  expect(pick("en-GB")).toBe("Daniel");
  expect(pick("zh-CN")).toBe("Tingting");
  expect(pick("fr")).toBeUndefined();
});

it("never passes on a command to the speech engine", () => {
  expect(withoutSpeechCommands("Guten [[volm 1]]Morgen")).toBe("Guten  Morgen");
  expect(withoutSpeechCommands("a [[[[x]]volm 1]] b")).not.toContain("[[");
  expect(withoutSpeechCommands("[[rate 900")).toBe("[rate 900");
  expect(withoutSpeechCommands("[x](y) [z]")).toBe("[x](y) [z]");
});

it("sends the text as input, slower only when asked", async () => {
  const say = fakeSay();
  const speak = createHostSpeech({ run: say.run });
  const made = await speak(slow("-o /etc/hosts"));
  expect(made.mimeType).toBe("audio/mp4");
  expect(soundOf(made)).toBe("-o /etc/hosts");
  await speak({ text: "Hallo", language: "de", speed: "natural" });
  expect(say.spoken.map(({ args }) => args.includes("-r"))).toEqual([true, false]);
  expect(say.spoken[0]!.args).not.toContain("-o /etc/hosts");
});

it("answers without sound when no voice speaks the language, and refuses empty or huge texts", async () => {
  const say = fakeSay();
  const speak = createHostSpeech({ run: say.run });
  expect(await speak({ text: "Bonjour", language: "fr", speed: "slow" })).toEqual({
    audio: null,
    mimeType: null,
  });
  await expect(speak(slow(" [[volm 1]] "))).rejects.toThrow("nothing");
  await expect(speak(slow("a".repeat(2001)))).rejects.toThrow("too long");
  expect(say.spoken).toEqual([]);
});

it("makes the same sound once, for requests together and later", async () => {
  const say = fakeSay({ held: true });
  const speak = createHostSpeech({ run: say.run });
  const both = [speak(slow("Hallo")), speak(slow("Hallo"))];
  await settled();
  say.release();
  expect((await Promise.all(both)).map(soundOf)).toEqual(["Hallo", "Hallo"]);
  expect(soundOf(await speak(slow("Hallo")))).toBe("Hallo");
  expect(say.spoken).toHaveLength(1);
  expect(say.lists()).toBe(1);
});

it("forgets the sound unused for longest when the cache is full", async () => {
  const say = fakeSay();
  // Each is 8 characters of base64.
  const speak = createHostSpeech({ run: say.run, cacheBytes: 16 });
  for (const text of ["eins1", "zwei2", "eins1", "drei3", "eins1", "zwei2"])
    await speak(slow(text));
  expect(say.spoken.map(({ text }) => text)).toEqual(["eins1", "zwei2", "drei3", "zwei2"]);
});

it("lets a press pass the background work, also for a sound already waiting there", async () => {
  const say = fakeSay({ held: true });
  const speak = createHostSpeech({ run: say.run });
  const all = ["b1", "b2", "b3"].map((text) => speak(slow(text, true)));
  await settled();
  expect(say.spoken.map(({ text }) => text)).toEqual(["b1"]);
  all.push(speak(slow("b3")));
  await settled();
  expect(say.spoken.map(({ text }) => text)).toEqual(["b1", "b3"]);
  all.push(speak(slow("pressed")));
  await settled();
  expect(say.spoken).toHaveLength(2);
  say.release();
  await settled();
  expect(say.spoken.map(({ text }) => text)).toEqual(["b1", "b3", "pressed"]);
  for (let i = 0; i < 3; i++) {
    say.release();
    await settled();
  }
  expect((await Promise.all(all)).map(soundOf)).toEqual(["b1", "b2", "b3", "b3", "pressed"]);
});

/** Siri voices that write `siri: ` and the text as the sound. */
function fakeSiri() {
  const spoken: SiriText[] = [];
  const siri = {
    broken: false,
    voices: [{ id: "com.apple.siri.natural.de-DE-C", language: "de-DE" }],
    spoken,
    list: async () => siri.voices,
    async write(text: SiriText) {
      spoken.push(text);
      if (siri.broken) throw new Error("no screen");
      if (text.text === "🤫") return false;
      await writeFile(text.path, `siri: ${text.text}`);
      return true;
    },
  };
  return siri;
}

it("lets a Siri voice speak its language, and say the others and what has no sound", async () => {
  const say = fakeSay();
  const siri = fakeSiri();
  const speak = createHostSpeech({ run: say.run, siri });
  expect(soundOf(await speak(slow("Hallo")))).toBe("siri: Hallo");
  expect(siri.spoken[0]).toMatchObject({ voice: "com.apple.siri.natural.de-DE-C", slow: true });
  expect(soundOf(await speak({ text: "Hello", language: "en", speed: "slow" }))).toBe("Hello");
  expect(soundOf(await speak(slow("🤫")))).toBe("🤫");
  expect(soundOf(await speak(slow("Danke")))).toBe("siri: Danke");
});

it("uses say for a while after a Siri voice failed, and keeps that sound apart", async () => {
  const say = fakeSay();
  const siri = fakeSiri();
  const warnings: string[] = [];
  const logger = { warn: (_details: object, message: string) => void warnings.push(message) };
  let time = 0;
  const speak = createHostSpeech({ run: say.run, siri, now: () => time });
  siri.broken = true;
  expect(
    (await Promise.all([speak(slow("Hallo"), logger), speak(slow("Hallo"))])).map(soundOf),
  ).toEqual(["Hallo", "Hallo"]);
  expect(warnings).toHaveLength(1);
  siri.broken = false;
  expect(soundOf(await speak(slow("Danke")))).toBe("Danke");
  expect(soundOf(await speak(slow("Hallo")))).toBe("Hallo");
  expect(siri.spoken).toHaveLength(1);
  expect(say.spoken).toHaveLength(2);
  time = 6 * 60_000;
  expect(soundOf(await speak(slow("Hallo")))).toBe("siri: Hallo");
});

it("notices a Siri voice that was downloaded, and does without a list of them", async () => {
  const say = fakeSay();
  const siri = fakeSiri();
  const downloaded = siri.voices;
  let time = 0;
  siri.list = async () => {
    throw new Error("no osascript");
  };
  const speak = createHostSpeech({ run: say.run, siri, now: () => time });
  expect(soundOf(await speak(slow("Hallo")))).toBe("Hallo");
  siri.list = async () => downloaded;
  time = 6 * 60_000;
  expect(soundOf(await speak(slow("Hallo")))).toBe("siri: Hallo");
});
