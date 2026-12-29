import { describe, expect, it } from "vitest";
import { Buffer } from "buffer";
import { parsePcm16Wav } from "@/utils/pcm16-wav";
import { beyondLimit, wavOf } from "./said-store";

describe("what the reader said", () => {
  it("becomes a file with the same samples", () => {
    const samples = [new Int16Array([1, -2, 3]), new Int16Array([32767, -32768])];
    const file = wavOf(samples.map(({ buffer }) => Buffer.from(buffer).toString("base64")));
    expect(parsePcm16Wav(file.buffer as ArrayBuffer)).toEqual({
      sampleRate: 16_000,
      samples: new Int16Array([1, -2, 3, 32767, -32768]),
    });
  });

  it("makes room by its oldest recordings", () => {
    const minute = 60_000;
    const newestFirst = Array.from({ length: 10 }, (_, id) => ({
      id: `${id}`,
      durationMs: minute,
    }));
    expect(beyondLimit(newestFirst)).toEqual(["7", "8", "9"]);
    expect(beyondLimit(newestFirst.slice(0, 7))).toEqual([]);
  });
});
