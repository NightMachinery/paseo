import { expect, test } from "vitest";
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
import { placeVoice, writeOutVoice } from "./voice-messages.js";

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
