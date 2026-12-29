// Speaks with the real voices of this Mac, silently. Run it after a macOS update.
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSpeaker, type SpeechOutcome } from "./ypaseo-speech.js";

const SENTENCE = "In the morning the teacher walks her dog through the small park near the river.";
const english = { language: "en-US", speed: "slow" } as const;
const onMac = it.runIf(process.platform === "darwin" && !process.env.CI);

beforeAll(() => void (process.env.YPASEO_SPEECH_VOLUME = "0"));
afterAll(() => void delete process.env.YPASEO_SPEECH_VOLUME);

async function timed(speech: Promise<SpeechOutcome>) {
  const start = performance.now();
  return { outcome: await speech, ms: performance.now() - start };
}

function helperMegabytes(): number {
  const pid = execFileSync("pgrep", ["-P", String(process.pid), "osascript"])
    .toString()
    .trim();
  return Number(execFileSync("ps", ["-o", "rss=", "-p", pid]).toString()) / 1024;
}

onMac(
  "plays a sentence to its end, stops at once, and keeps a single copy of the voice",
  async () => {
    const speaker = createSpeaker();
    // speakUtterance told the end of this after 60 ms, and stopped it after 2.4 s.
    const whole = await timed(speaker.speak({ ...english, text: SENTENCE }));
    expect(whole.outcome).toBe("done");
    expect(whole.ms).toBeGreaterThan(3500);
    const before = helperMegabytes();

    const presses = Array.from({ length: 10 }, () => speaker.speak({ ...english, text: "Hello" }));
    expect((await Promise.all(presses)).filter((outcome) => outcome === "done")).toHaveLength(1);
    for (let i = 0; i < 5; i++) speaker.prepare("en-US");
    const word = await timed(speaker.speak({ ...english, text: "Hello" }));
    expect(word.outcome).toBe("done");
    expect(helperMegabytes() - before).toBeLessThan(150);

    const stopped = timed(speaker.speak({ ...english, text: SENTENCE }));
    setTimeout(() => speaker.stop(), 1000);
    expect(await stopped).toMatchObject({ outcome: "stopped" });
    // A new helper is ready before the old one would have finished the text, about 13 s.
    void speaker.speak({ ...english, text: SENTENCE.repeat(20) });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    speaker.stop();
    const after = await timed(speaker.speak({ ...english, text: "Hello" }));
    expect(after.outcome).toBe("done");
    expect(after.ms).toBeLessThan(6000);
  },
  60_000,
);
