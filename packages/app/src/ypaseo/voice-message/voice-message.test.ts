import { Buffer } from "buffer";
import { expect, it, vi } from "vitest";
import { copyAudio, recognizeAudio } from "./audio-clipboard";
import { splitPasted } from "./use-voice-upload";
import { uploadVoice, voiceFile } from "./voice-file";

const SECOND = Buffer.alloc(32_000, 1).toString("base64");
const at = new Date(2026, 11, 30, 9, 5, 7);

it("makes a file of a dictation that says when it was, and how long", () => {
  const file = voiceFile({ segments: [SECOND, SECOND], transcript: "Hallo" }, at);
  expect(file).toMatchObject({
    fileName: "voice 2026-12-30 09.05.07.wav",
    mimeType: "audio/wav",
    durationMs: 2000,
    transcript: "Hallo",
  });
  expect(file.bytes).toHaveLength(44 + 64_000);
  expect(Buffer.from(file.bytes).toString("latin1", 0, 4)).toBe("RIFF");
});

it("uploads it as audio, with its words beside it", async () => {
  const uploadFile = vi.fn(
    async ({ fileName, mimeType }: { fileName: string; mimeType: string }) => ({
      file: { type: "uploaded_file" as const, id: "1", fileName, mimeType, size: 1, path: "/u/1" },
      error: null,
    }),
  );
  const client = { uploadFile } as unknown as Parameters<typeof uploadVoice>[0];
  const voice = voiceFile({ segments: [SECOND], transcript: "Hallo" }, at);
  expect(await uploadVoice(client, voice)).toMatchObject({
    kind: "file",
    attachment: { id: "1", role: "audio", transcript: "Hallo", durationMs: 1000 },
  });
  expect(uploadFile.mock.calls[0]![0]).not.toHaveProperty("transcript");
  expect(
    (await uploadVoice(client, voiceFile({ segments: [SECOND] }))).attachment,
  ).not.toHaveProperty("transcript");
});

it("gives a pasted recording its words back only when it is the one that was copied", async () => {
  const voice = voiceFile({ segments: [SECOND], transcript: "Hallo" }, at);
  expect(await copyAudio(voice)).toBe(false);
  const pasted = { fileName: "copy.wav", mimeType: "audio/wav", bytes: voice.bytes.slice() };
  expect(recognizeAudio(pasted)).toMatchObject({ transcript: "Hallo", fileName: "copy.wav" });
  const other = { ...pasted, bytes: voice.bytes.map((byte) => byte ^ 1) };
  expect(recognizeAudio(other)).toBe(other);
});

it("takes pasted audio as a recording only for a model that hears", () => {
  const files = [
    { name: "a.wav", type: "" },
    { name: "b.txt", type: "text/plain" },
    { name: "c", type: "audio/mp4" },
  ];
  const [a, b, c] = files;
  expect(splitPasted(files, true)).toEqual({ recordings: [a, c], others: [b] });
  expect(splitPasted(files, false)).toEqual({ recordings: [], others: files });
});
