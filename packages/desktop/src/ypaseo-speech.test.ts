import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  createSpeaker,
  createSpeechCommandHandlers,
  MAX_SPOKEN_LENGTH,
  parseSpeechRequest,
} from "./ypaseo-speech.js";

class FakeHelper extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  kill() {
    this.killed = true;
    this.emit("close", null);
  }
  commands(): Record<string, unknown>[] {
    const written = this.stdin.read()?.toString() ?? "";
    return written
      .split("\n")
      .filter(Boolean)
      .map((line: string) => JSON.parse(line));
  }
  async print(event: Record<string, unknown>) {
    this.stdout.write(`${JSON.stringify(event)}\n`);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function fakeMac(idleMs?: number, startMs?: number) {
  const helpers: FakeHelper[] = [];
  const speaker = createSpeaker({
    platform: "darwin",
    idleMs,
    startMs,
    start: () => {
      const helper = new FakeHelper();
      helpers.push(helper);
      return helper as unknown as ChildProcess;
    },
  });
  return { helpers, speaker };
}

const hello = { text: "Guten Morgen", language: "de", speed: "slow" } as const;

describe("parseSpeechRequest", () => {
  it("speaks slowly unless natural speed is asked for", () => {
    expect(parseSpeechRequest({ text: " Hola ", language: "es-MX" })).toEqual({
      text: "Hola",
      language: "es-MX",
      speed: "slow",
    });
    expect(parseSpeechRequest({ ...hello, speed: "natural" }).speed).toBe("natural");
  });

  it.each([
    ["no text", { text: " ", language: "de" }],
    ["an option in place of a language", { text: "Hallo", language: "-e" }],
    ["shell characters in the language", { text: "Hallo", language: "de;ls" }],
    ["a text that is too long", { text: "a".repeat(MAX_SPOKEN_LENGTH + 1), language: "de" }],
    ["no arguments", undefined],
  ])("rejects %s", (_name, args) => {
    expect(() => parseSpeechRequest(args)).toThrow();
  });
});

describe("createSpeaker", () => {
  it("keeps one helper for every press", async () => {
    const { helpers, speaker } = fakeMac();
    const first = speaker.speak(hello);
    expect(helpers[0]!.commands()).toEqual([
      { id: 1, text: "Guten Morgen", language: "de", rate: 0.1 },
    ]);
    await helpers[0]!.print({ id: 1, event: "start" });
    await helpers[0]!.print({ id: 1, event: "done" });
    await expect(first).resolves.toBe("done");

    const second = speaker.speak({ ...hello, speed: "natural" });
    expect(helpers[0]!.commands()).toMatchObject([{ id: 2, rate: 0.5 }]);
    await helpers[0]!.print({ id: 2, event: "no-voice" });
    await expect(second).resolves.toBe("no-voice");
    expect(helpers).toHaveLength(1);
  });

  it("stops the first text when another starts, and ignores its late events", async () => {
    const { helpers, speaker } = fakeMac();
    const first = speaker.speak(hello);
    const second = speaker.speak({ ...hello, text: "Danke" });
    await expect(first).resolves.toBe("stopped");
    await helpers[0]!.print({ id: 1, event: "stopped" });
    speaker.stop();
    await expect(second).resolves.toBe("stopped");
    expect(helpers[0]!.commands().at(-1)).toEqual({ stop: true });
  });

  it("replaces a helper that is busy with a long text, which nothing cancels", async () => {
    const { helpers, speaker } = fakeMac();
    const long = { ...hello, text: "Guten Morgen. ".repeat(20) };
    const first = speaker.speak(long);
    speaker.stop();
    await expect(first).resolves.toBe("stopped");
    expect(helpers.map(({ killed }) => killed)).toEqual([true, false]);
    expect(helpers[1]!.commands()).toEqual([{ prepare: "de" }]);

    const second = speaker.speak(long);
    const third = speaker.speak(hello);
    await expect(second).resolves.toBe("stopped");
    expect(helpers.map(({ killed }) => killed)).toEqual([true, true, false]);
    await helpers[2]!.print({ id: 3, event: "done" });
    await expect(third).resolves.toBe("done");
  });

  it("reports a helper that died, and starts a new one", async () => {
    const { helpers, speaker } = fakeMac();
    const failed = speaker.speak(hello);
    helpers[0]!.stderr.write("execution error: boom\nmore");
    await new Promise((resolve) => setImmediate(resolve));
    helpers[0]!.emit("close", 1);
    await expect(failed).rejects.toThrow("execution error: boom");
    void speaker.speak(hello);
    expect(helpers).toHaveLength(2);
  });

  it("replaces a helper that hangs before it speaks, but not one that speaks for long", async () => {
    const { helpers, speaker } = fakeMac(undefined, 20);
    await expect(speaker.speak(hello)).rejects.toThrow("did not start");
    expect(helpers[0]!.killed).toBe(true);

    const second = speaker.speak(hello);
    await helpers[1]!.print({ id: 2, event: "start" });
    await new Promise((resolve) => setTimeout(resolve, 40));
    await helpers[1]!.print({ id: 2, event: "done" });
    await expect(second).resolves.toBe("done");
    expect(helpers).toHaveLength(2);
  });

  it("ends an unused helper, and the current one when the app quits", async () => {
    const { helpers, speaker } = fakeMac(5);
    speaker.prepare("de");
    expect(helpers[0]!.commands()).toEqual([{ prepare: "de" }]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(helpers[0]!.killed).toBe(true);
    speaker.prepare("de");
    speaker.end();
    expect(helpers.map(({ killed }) => killed)).toEqual([true, true]);
  });

  it("leaves speaking to the renderer off macOS", async () => {
    const speaker = createSpeaker({
      platform: "linux",
      start: () => {
        throw new Error("must not start");
      },
    });
    speaker.prepare("de");
    await expect(speaker.speak(hello)).resolves.toBe("unsupported");
  });
});

it("registers its commands", () => {
  expect(Object.keys(createSpeechCommandHandlers())).toEqual([
    "ypaseo_speak",
    "ypaseo_stop_speaking",
    "ypaseo_prepare_speech",
  ]);
});
