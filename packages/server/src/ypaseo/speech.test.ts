import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { SynthesizeSpeechRequest } from "@getpaseo/protocol/ypaseo/speech";
import { createHostSpeech, parseVoices, pickVoice, withoutSpeechCommands } from "./speech.js";
import type { SiriText, SiriVoices } from "./siri-voice.js";
import { createSoundFiles } from "./sound-files.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((each) => rm(each, { recursive: true })));
});

async function createHost({
  directory,
  maxBytes = 1000,
  ...given
}: {
  run: Parameters<typeof createHostSpeech>[0]["run"];
  siri?: SiriVoices;
  now?: () => number;
  directory?: string;
  maxBytes?: number;
}) {
  if (!directory) {
    directory = await mkdtemp(join(tmpdir(), "speech-test-"));
    directories.push(directory);
  }
  const files = createSoundFiles({ directory, maxBytes });
  const host = createHostSpeech({ gatherMs: 20, ...given, files });
  type Logger = Parameters<typeof host.synthesize>[1];
  const speak = (request: SynthesizeSpeechRequest, logger?: Logger) =>
    host.synthesize(request, logger);
  return Object.assign(speak, host, { directory });
}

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
  const speak = await createHost({ run: say.run });
  const made = await speak(slow("-o /etc/hosts"));
  expect(made.mimeType).toBe("audio/mp4");
  expect(soundOf(made)).toBe("-o /etc/hosts");
  await speak({ text: "Hallo", language: "de", speed: "natural" });
  expect(say.spoken.map(({ args }) => args.includes("-r"))).toEqual([true, false]);
  expect(say.spoken[0]!.args).not.toContain("-o /etc/hosts");
});

it("answers without sound when no voice speaks the language, and refuses empty or huge texts", async () => {
  const say = fakeSay();
  const speak = await createHost({ run: say.run });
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
  const speak = await createHost({ run: say.run });
  const both = [speak(slow("Hallo")), speak(slow("Hallo"))];
  await settled();
  say.release();
  expect((await Promise.all(both)).map(soundOf)).toEqual(["Hallo", "Hallo"]);
  expect(soundOf(await speak(slow("Hallo")))).toBe("Hallo");
  expect(say.spoken).toHaveLength(1);
  expect(say.lists()).toBe(1);
});

it("forgets the sound unused for longest when the store is full", async () => {
  const say = fakeSay();
  const speak = await createHost({ run: say.run, maxBytes: 10 });
  for (const text of ["eins1", "zwei2", "eins1", "drei3", "eins1", "zwei2"])
    await speak(slow(text));
  expect(say.spoken.map(({ text }) => text)).toEqual(["eins1", "zwei2", "drei3", "zwei2"]);
});

it("lets a press pass the background work, also for a sound already waiting there", async () => {
  const say = fakeSay({ held: true });
  const speak = await createHost({ run: say.run });
  const all = ["b1", "b2", "b3"].map((text) => speak(slow(text, true)));
  await settled();
  expect(say.spoken.map(({ text }) => text)).toEqual(["b1"]);
  all.push(speak(slow("b3")), speak(slow("pressed")));
  await settled();
  // One text at a time, and of two presses the last one first.
  expect(say.spoken).toHaveLength(1);
  for (let i = 0; i < 4; i++) {
    say.release();
    await settled();
  }
  expect(say.spoken.map(({ text }) => text)).toEqual(["b1", "pressed", "b3", "b2"]);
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
  const speak = await createHost({ run: say.run, siri });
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
  const speak = await createHost({ run: say.run, siri, now: () => time });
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
  const speak = await createHost({ run: say.run, siri, now: () => time });
  expect(soundOf(await speak(slow("Hallo")))).toBe("Hallo");
  siri.list = async () => downloaded;
  time = 6 * 60_000;
  expect(soundOf(await speak(slow("Hallo")))).toBe("siri: Hallo");
  siri.list = async () => {
    throw new Error("busy");
  };
  time = 12 * 60_000;
  expect(await speak(slow("Danke"))).toMatchObject({ voice: SIRI });
});

const ahead = (...texts: string[]) => ({
  sounds: texts.map((text) => ({ text, language: "de", speed: "slow" as const })),
  languages: ["de"],
});
const ANNA = "Anna (Premium)#1";
const SIRI = "com.apple.siri.natural.de-DE-C#1";
const heard = ({ sounds }: { sounds: { index: number; audio: string | null }[] }) =>
  sounds.map((sound) => [sound.index, soundOf(sound)]);

it("answers with the sounds that are ready, and waits for the first when none is", async () => {
  const say = fakeSay({ held: true });
  const speak = await createHost({ run: say.run });
  const first = speak.getSounds(ahead("a", "b", "c"));
  await settled();
  say.release();
  expect(await first).toMatchObject({
    voices: [{ language: "de", voice: ANNA }],
    sounds: [{ index: 0, voice: ANNA }],
  });
  // `a` is there, so nothing waits for the others, which are made meanwhile.
  expect(heard(await speak.getSounds(ahead("a", "b", "c")))).toEqual([[0, "a"]]);
  const rest = speak.getSounds(ahead("b", "c"));
  say.release();
  await settled();
  say.release();
  expect(heard(await rest)[0]).toEqual([0, "b"]);
  expect(say.spoken.map(({ text }) => text)).toEqual(["a", "b", "c"]);
});

it("keeps sounds beyond a restart", async () => {
  const say = fakeSay();
  const { directory, synthesize } = await createHost({ run: say.run });
  await synthesize(slow("Hallo"));
  const later = await createHost({ run: say.run, directory });
  expect(heard(await later.getSounds(ahead("Hallo")))).toEqual([[0, "Hallo"]]);
  expect(soundOf(await later(slow("Hallo")))).toBe("Hallo");
  expect(say.spoken).toHaveLength(1);
});

it("says at once which sounds it never makes ahead", async () => {
  const speak = await createHost({ run: fakeSay().run });
  const answer = await speak.getSounds({
    sounds: [
      { text: "[[x]]", language: "de", speed: "slow" },
      { text: "a".repeat(501), language: "de", speed: "slow" },
      { text: "Bonjour", language: "fr", speed: "slow" },
    ],
    languages: ["fr"],
  });
  expect(answer).toEqual({
    voices: [{ language: "fr", voice: null }],
    sounds: [0, 1, 2].map((index) => ({ index, audio: null })),
  });
});

it("lets no other voice stand in ahead, but tells which one spoke after a press", async () => {
  const say = fakeSay();
  const siri = fakeSiri();
  let time = 0;
  const speak = await createHost({ run: say.run, siri, now: () => time });
  siri.broken = true;
  const voices = [{ language: "de", voice: SIRI }];
  expect(await speak.getSounds(ahead("Hallo"))).toEqual({ voices, sounds: [] });
  expect(await speak.getSounds(ahead("Hallo"))).toEqual({ voices, sounds: [] });
  expect(siri.spoken).toHaveLength(1);
  expect(say.spoken).toEqual([]);
  expect(await speak(slow("Hallo"))).toMatchObject({ voice: ANNA });
  siri.broken = false;
  time = 6 * 60_000;
  expect(heard(await speak.getSounds(ahead("Hallo")))).toEqual([[0, "siri: Hallo"]]);
  // A text without a sound is not tried over and over.
  expect(heard(await speak.getSounds(ahead("🤫")))).toEqual([[0, null]]);
  expect(heard(await speak.getSounds(ahead("🤫")))).toEqual([[0, null]]);
  expect(siri.spoken.map(({ text }) => text)).toEqual(["Hallo", "Hallo", "🤫"]);
});

it("makes the sounds of a card slowly first, in the chats where an app asked", async () => {
  const say = fakeSay();
  let time = 0;
  const speak = await createHost({ run: say.run, now: () => time });
  expect(speak.wants("chat")).toBe(false);
  await speak.getSounds({ agentId: "chat", sounds: [], languages: ["de"] });
  expect(speak.wants("chat")).toBe(true);
  const card = (text: string) => [{ text, language: "de", words: text.split(" ") }];
  await Promise.all([speak.prepare(card("Der Zug")), speak.prepare(card("Der Bus"))]);
  expect(say.spoken.map(({ text, args }) => (args.includes("-r") ? text : `${text} 1x`))).toEqual([
    "Der Zug",
    "Der",
    "Zug",
    "Der Bus",
    "Bus",
    "Der Zug 1x",
    "Der Bus 1x",
  ]);
  time = 25 * 60 * 60_000;
  expect(speak.wants("chat")).toBe(false);
});
