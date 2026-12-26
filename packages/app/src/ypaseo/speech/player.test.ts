import { expect, it } from "vitest";
import { createSpeechPlayer } from "./player";
import type { SpeechOutcome, SpeechRequest } from "./types";
import { pickVoice } from "./voices";

const hallo: SpeechRequest = { text: "Hallo", language: "de", speed: "slow" };

function setup() {
  const spoken: { request: SpeechRequest; end(outcome: SpeechOutcome): void }[] = [];
  let stops = 0;
  const player = createSpeechPlayer({
    speak: (request) => new Promise((end) => spoken.push({ request, end })),
    stop: () => void (stops += 1),
    prepare() {},
    preload: () => () => {},
  });
  return { player, spoken, stops: () => stops };
}

it("stops on a second press, and restarts at the other speed", async () => {
  const { player, spoken, stops } = setup();
  void player.toggle(hallo);
  expect(player.speedOf("Hallo", "de")).toBe("slow");
  void player.toggle({ ...hallo, speed: "natural" });
  expect(player.speedOf("Hallo", "de")).toBe("natural");
  expect(spoken).toHaveLength(2);
  expect(stops()).toBe(0);
  await player.toggle({ ...hallo, speed: "natural" });
  expect(player.speedOf("Hallo", "de")).toBeNull();
  expect(stops()).toBe(1);
});

it("keeps showing the second text when the first reports its end", async () => {
  const { player, spoken } = setup();
  const first = player.toggle(hallo);
  void player.toggle({ ...hallo, text: "Danke" });
  spoken[0]!.end("stopped");
  await first;
  expect(player.speedOf("Danke", "de")).toBe("slow");
  spoken[1]!.end("done");
  await new Promise((resolve) => setTimeout(resolve));
  expect(player.speedOf("Danke", "de")).toBeNull();
});

it("prefers a voice on this device to one that sends the text away", () => {
  const voice = (name: string, lang: string, localService: boolean, isDefault = false) => ({
    name,
    lang,
    localService,
    default: isDefault,
  });
  const remote = voice("remote", "de-DE", false, true);
  const local = voice("local", "de-AT", true);
  expect(pickVoice([remote, local, voice("other", "en-US", true, true)], "de-DE")).toBe(local);
  expect(pickVoice([remote], "de")).toBe(remote);
  expect(pickVoice([remote], "fr")).toBeNull();
});
