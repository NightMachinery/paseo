import { mkdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  saidInMessage,
  textWithVoice,
  transcriptBlock,
} from "@getpaseo/protocol/ypaseo/voice-text";
import { envelopeMessage, projectAgentMessages } from "../server/agent/agent-messages/envelope.js";
import type {
  AgentPromptContentBlock,
  AgentPromptInput,
  AgentTimelineItem,
} from "../server/agent/agent-sdk-types.js";
import { resolveAgentPrompt } from "../server/agent/prompt-attachments.js";
import { materializeProviderAudio } from "../server/agent/providers/provider-image-output.js";
import {
  placeVoice,
  rowsWithLateWords,
  saveVoiceWords,
  withKeptTranscripts,
  writeOutVoice,
} from "./voice-messages.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

const voice = (transcript?: string) => ({
  type: "audio" as const,
  data: "bTRh",
  mimeType: "audio/wav",
  ...(transcript ? { transcript } : {}),
});
const clip = (id: string, transcript?: string) => ({
  id,
  fileName: `${id}.wav`,
  mimeType: "audio/wav",
  size: 3,
  path: `/u/${id}`,
  ...(transcript ? { transcript } : {}),
});
const textOf = (prompt: AgentPromptInput) =>
  (prompt as AgentPromptContentBlock[])
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");

/** Three messages of a person that waited together. */
const batch = () =>
  [
    envelopeMessage([{ type: "text", text: "First" }, voice("one")], null, "a"),
    envelopeMessage([voice("two"), voice("three")], null, "b"),
    envelopeMessage("Last", null, "c"),
  ].flatMap(({ prompt }) =>
    typeof prompt === "string" ? [{ type: "text" as const, text: prompt }] : prompt,
  );
const audio = [clip("1", "one"), clip("2", "two"), clip("3", "three")];
const record = (prompt: AgentPromptInput): AgentTimelineItem[] => {
  const items = projectAgentMessages({ type: "user_message", text: textOf(prompt), audio });
  placeVoice(items, prompt, audio);
  return items;
};

test("messages that shared a prompt each show their own recordings", () => {
  expect(record(batch())).toEqual([
    { type: "user_message", text: "First", clientMessageId: "a", audio: [audio[0]] },
    { type: "user_message", text: "", clientMessageId: "b", audio: [audio[1], audio[2]] },
    { type: "user_message", text: "Last", clientMessageId: "c" },
  ]);
});

test("for a model that cannot hear, the words stay inside the message they belong to", () => {
  const prompt = writeOutVoice(batch());
  expect((prompt as AgentPromptContentBlock[]).every((block) => block.type === "text")).toBe(true);
  expect(record(prompt)).toEqual([
    {
      type: "user_message",
      text: `First\n\n${transcriptBlock("one")}`,
      clientMessageId: "a",
      audio: [audio[0]],
    },
    {
      type: "user_message",
      text: `${transcriptBlock("two")}\n\n${transcriptBlock("three")}`,
      clientMessageId: "b",
      audio: [audio[1], audio[2]],
    },
    { type: "user_message", text: "Last", clientMessageId: "c" },
  ]);
});

test("a recording without words is left for the caller to refuse", () => {
  expect(writeOutVoice([voice(), voice("said")])).toEqual([
    voice(),
    { type: "text", text: transcriptBlock("said") },
  ]);
});

test("a recording from an agent shows its words in the agent's card", () => {
  const source = { kind: "agent-message" as const, agentId: "lead" };
  const { prompt } = envelopeMessage([voice("Look here.")], source, "a");
  const own = [clip("1", "Look here.")];
  const items = projectAgentMessages({ type: "user_message", text: textOf(prompt), audio: own });
  placeVoice(items, prompt, own);
  expect(items).toMatchObject([{ type: "tool_call", detail: { text: "Look here." } }]);
});

test("words that contain a fence get a longer one", () => {
  expect(transcriptBlock("a ``` b")).toBe("````speech-to-text\na ``` b\n````");
});

test("a message is named by its text and what was said in it", () => {
  const file = { type: "uploaded_file" as const, ...clip("1", " Open the door. ") };
  expect(saidInMessage(" Hi ", [{ ...file, role: "audio" }, file])).toBe("Hi\n\nOpen the door.");
  expect(saidInMessage(undefined, undefined)).toBe("");
});

test("words a model already got as text are not said twice", () => {
  const spoken = [{ transcript: "Wo ist er?" }, { transcript: "Und wer?" }];
  const text = transcriptBlock("Wo ist er?");
  expect(textWithVoice(text, spoken)).toBe(`${text}\n\nUnd wer?`);
});

describe("a recording that was sent before its words", () => {
  let home: string;
  let path: string;
  beforeEach(async () => {
    home = await realpath(await createTempDir("paseo-late-words-", { cleanup: "manual" }));
    vi.stubEnv("PASEO_HOME", home);
    await mkdir(join(home, "uploads", "a"), { recursive: true });
    path = join(home, "uploads", "a", "voice.wav");
    await writeFile(path, "sound");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await removeTempDir(home);
  });

  const save = (words: string, to = path) =>
    saveVoiceWords({ type: "voice.save_words.request", requestId: "1", path: to, words }, home);
  const saved = { type: "voice.save_words.response", payload: { requestId: "1", error: null } };
  const rows = (): { item: AgentTimelineItem }[] => [
    { item: { type: "assistant_message", text: "Hi" } },
    {
      item: { type: "user_message", text: "", audio: [{ ...clip("a"), path, wordsLater: true }] },
    },
  ];
  const recording = async () => {
    const [, { item }] = await rowsWithLateWords(rows());
    return item.type === "user_message" ? item.audio?.[0] : null;
  };

  test("gets them when the chat is read again", async () => {
    expect(await recording()).toMatchObject({ wordsLater: true });
    expect(await save(" Take the red one. ")).toEqual(saved);
    expect(await recording()).toEqual({ ...clip("a", "Take the red one."), path });
  });

  test("waits for none when nothing was understood, or nobody writes them anymore", async () => {
    await save("");
    expect(await recording()).toEqual({ ...clip("a"), path });
    await rm(`${path}.txt`);
    expect(await recording()).toMatchObject({ wordsLater: true });
    const longAgo = new Date(Date.now() - 2 * 60 * 60_000);
    await utimes(path, longAgo, longAgo);
    expect(await recording()).toEqual({ ...clip("a"), path });
  });

  test("goes out of the queue with the words that arrived meanwhile", async () => {
    const attachment = {
      ...clip("a"),
      path,
      type: "uploaded_file" as const,
      role: "audio" as const,
      wordsLater: true,
    };
    const send = () => resolveAgentPrompt({ paseoHome: home, text: "", attachments: [attachment] });
    const early = await send();
    expect(early.uploadedImages).toMatchObject([{ wordsLater: true }]);
    expect(early.prompt).toMatchObject([{ type: "audio" }]);
    await save("Take the red one.");
    const late = await send();
    expect(late.uploadedImages[0]).toMatchObject({ transcript: "Take the red one." });
    expect(late.uploadedImages[0]).not.toHaveProperty("wordsLater");
    expect(writeOutVoice(late.prompt)).toEqual([
      { type: "text", text: transcriptBlock("Take the red one.") },
    ]);
  });

  test("has them beside the copy that Codex reads", async () => {
    const data = (await readFile(path)).toString("base64");
    const copy = await materializeProviderAudio({ data, mimeType: "audio/wav" });
    await save("Take the red one.");
    const item = { type: "user_message" as const, text: "", audio: [{ ...clip("c"), ...copy }] };
    expect(await withKeptTranscripts(item)).toMatchObject({
      audio: [{ transcript: "Take the red one." }],
    });
  });

  test("is the only kind of file that gets any", async () => {
    const outside = join(home, "notes");
    await writeFile(outside, "mine");
    expect(await save("x", outside)).toMatchObject({
      payload: { error: expect.stringContaining("outside the uploads directory") },
    });
    await expect(readFile(`${outside}.txt`)).rejects.toThrow("ENOENT");
  });
});
