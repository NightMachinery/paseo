import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { readRecordings, uploadRecordings, wavDurationMs } from "./send-audio.js";

let folder: string;
const inFolder = (name: string) => join(folder, name);

/** Half a second at 16 kHz, 16 bit, one channel. */
function wav(): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt32LE(32_000, 28);
  header.write("data", 36);
  header.writeUInt32LE(16_000, 40);
  return Buffer.concat([header, Buffer.alloc(16_000)]);
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "send-audio-"));
  await writeFile(inFolder("a.wav"), wav());
  await writeFile(inFolder("b.ogg"), "OggS");
  await writeFile(inFolder("c.txt"), "no");
  await writeFile(inFolder("empty.wav"), "");
  await writeFile(inFolder("big.wav"), "x");
  await truncate(inFolder("big.wav"), 25 * 1024 * 1024 + 1);
});
afterAll(() => rm(folder, { recursive: true, force: true }));

it("reads the recordings in their order, each with its own words", async () => {
  const read = await readRecordings([inFolder("a.wav"), inFolder("b.ogg")], ["", " Zwei. "]);
  expect(read).toMatchObject([
    { fileName: "a.wav", mimeType: "audio/wav", durationMs: 500 },
    { fileName: "b.ogg", mimeType: "audio/ogg", transcript: "Zwei." },
  ]);
  expect(read[0]).not.toHaveProperty("transcript");
  expect(read[1]).not.toHaveProperty("durationMs");
});

it.each([
  ["c.txt", "AUDIO_BAD_FORMAT"],
  ["empty.wav", "AUDIO_BAD_FORMAT"],
  ["big.wav", "AUDIO_TOO_LARGE"],
  ["gone.wav", "AUDIO_READ_ERROR"],
])("refuses %s with %s", async (name, code) => {
  await expect(readRecordings([inFolder(name)])).rejects.toMatchObject({
    code,
    details: "Nothing was sent.",
  });
});

it("refuses words without a recording", async () => {
  await expect(readRecordings([], ["Hallo"])).rejects.toMatchObject({
    code: "AUDIO_TEXT_WITHOUT_AUDIO",
  });
});

it("gives no length for what is not a plain WAV", () => {
  expect(wavDurationMs(Buffer.from("OggS and more than twelve bytes"))).toBeNull();
  expect(wavDurationMs(wav().subarray(0, 40))).toBeNull();
});

function host({
  features = { audioAttachments: true, audioTranscripts: true } as Record<string, boolean>,
  inputModalities = ["text", "audio"] as string[] | null,
} = {}) {
  const uploadFile = vi.fn(async ({ fileName }: { fileName: string }) => ({
    error: null,
    file: { type: "uploaded_file", id: fileName, fileName, mimeType: "m", size: 1, path: "/u" },
  }));
  const client = {
    getLastServerInfoMessage: () => ({ features }),
    fetchAgent: async () => ({ agent: { provider: "codex", cwd: "/", model: "ears" } }),
    getProvidersSnapshot: async () => ({
      entries: [
        {
          provider: "codex",
          models: [{ id: "ears", ...(inputModalities ? { inputModalities } : {}) }],
        },
      ],
    }),
    uploadFile,
  };
  return { client: client as unknown as Parameters<typeof uploadRecordings>[0], uploadFile };
}
const spoken = { fileName: "a.wav", mimeType: "audio/wav", bytes: new Uint8Array(1) };

it("uploads for a model that hears", async () => {
  const { client } = host();
  expect(await uploadRecordings(client, "x", [{ ...spoken, durationMs: 500 }])).toMatchObject([
    { id: "a.wav", role: "audio", durationMs: 500 },
  ]);
});

it.each([
  ["a model that does not hear", { inputModalities: ["text"] }],
  ["a model whose provider does not say", { inputModalities: null }],
  ["a host that takes no recordings", { features: {} }],
])("sends no bare recording to %s", async (_name, options) => {
  const { client, uploadFile } = host(options);
  await expect(uploadRecordings(client, "x", [spoken])).rejects.toMatchObject({
    code: "AUDIO_UNSUPPORTED",
  });
  expect(uploadFile).not.toHaveBeenCalled();
});

it("needs a model that hears only when words are missing, or the host would lose them", async () => {
  const withWords = [{ ...spoken, transcript: "Hallo" }];
  const deaf = { inputModalities: ["text"] };
  expect(await uploadRecordings(host(deaf).client, "x", withWords)).toMatchObject([
    { transcript: "Hallo" },
  ]);
  const old = host({ ...deaf, features: { audioAttachments: true } });
  await expect(uploadRecordings(old.client, "x", withWords)).rejects.toMatchObject({
    code: "AUDIO_UNSUPPORTED",
  });
});
