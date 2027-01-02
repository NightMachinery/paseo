import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CODEX_SOUND_SECONDS,
  resolveHearLast,
  SWAP_ABOVE_SECONDS,
} from "@getpaseo/protocol/ypaseo/old-recordings";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  CodexRewindPrefixes,
  type CodexRewindPrefix,
  withRewindPrefixes,
} from "../../server/agent/providers/codex/rewind-prefix.js";
import { sourceOf } from "../../server/agent/providers/codex/rewind.js";
import { readPaginatedHistory } from "../../server/agent/providers/codex/thread-history.js";
import {
  audioSeconds,
  oldRecordings,
  promptSeconds,
  type RawItem,
  writeOutRecordings,
} from "./items.js";
import { OldRecordings, writtenOutNotice } from "./session.js";
import { readModelItems } from "./swap.js";
import { answer, FakeCodex, reasoning, spoken, wav } from "./test-codex.js";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";

let dir: string;
let codex: FakeCodex;
beforeEach(async () => {
  dir = await createTempDir("old-recordings-", { cleanup: "manual" });
  codex = new FakeCodex(dir);
});
afterEach(() => removeTempDir(dir));

const sound = (name: string) => join(dir, `${name}.wav`);
const say = async (name: string, seconds: number, words?: string) => {
  if (words) await writeFile(`${sound(name)}.txt`, words);
  return spoken(`turn-${name}`, sound(name), seconds);
};
const texts = (items: readonly RawItem[]) =>
  items.flatMap((item) =>
    ((item.content ?? []) as { type: string; text?: string }[]).map((part) =>
      part.type === "input_audio" ? "(sound)" : (part.text ?? "").replace(/ path=".*"/, ""),
    ),
  );
const swap = (
  recordings: OldRecordings,
  threadId: string,
  messageIds: string[],
  prefixes: CodexRewindPrefix[] = [],
  newSeconds = 0,
) =>
  recordings.writeOut(
    {
      client: codex,
      threadId,
      details: async () => ({ prefixes, messageIds, fork: { cwd: "/work" } }),
    },
    100,
    newSeconds,
  );
const shown = async (threadId: string, prefixes: CodexRewindPrefix[]) => {
  const ids: unknown[] = [];
  const rows = withRewindPrefixes(codex, readPaginatedHistory(codex, threadId), prefixes);
  for await (const { item } of rows) ids.push((item as { id: string }).id);
  return ids;
};

describe("which recordings are written out", () => {
  test("the length of a WAV comes from its header", () => {
    expect(audioSeconds(wav(90))).toBeCloseTo(90, 0);
  });

  test("the newest that fit stay, and never a newer one goes before an older one", async () => {
    const items = [await say("a", 10), await say("b", 95), await say("c", 5), await say("d", 40)];
    expect(oldRecordings(items, 100).map(({ item }) => item)).toEqual([0, 1]);
  });

  test("the last turn stays whole, however long, with every message in it", async () => {
    const items = [
      await say("a", 10),
      spoken("last", sound("b"), 300),
      answer("go on"),
      spoken("last", sound("c"), 300),
    ];
    expect(oldRecordings(items, 60).map(({ item }) => item)).toEqual([0]);
    expect(oldRecordings(items, 0).map(({ item }) => item)).toEqual([0]);
  });

  test("the words take the place of the sound and its labels, and later reasoning goes", async () => {
    const items = [reasoning(), await say("a", 10), reasoning(), answer("ok"), await say("b", 10)];
    const words = new Map([[sound("a"), "guten Tag"]]);
    const next = writeOutRecordings(items, oldRecordings(items, 0), words);
    expect(texts(next)).toEqual([
      "look at this",
      "[Transcript of an earlier voice message, which may have mistakes: guten Tag]",
      "ok",
      "look at this",
      "<audio name=[Audio #1]>",
      "(sound)",
      "</audio>",
    ]);
    expect(next.map(({ type }) => type)).toEqual(["reasoning", "message", "message", "message"]);
    expect(next[1]!.internal_chat_message_metadata_passthrough).toMatchObject({
      content_item_kinds: ["user.text", "user.text"],
      content_item_metadata: [{}, {}],
    });
  });

  test("a recording without words leaves a note", async () => {
    const items = [await say("a", 12), await say("b", 10)];
    expect(texts(writeOutRecordings(items, oldRecordings(items, 0), new Map()))[1]).toBe(
      "[An earlier voice message of 12 s, without a transcript]",
    );
  });
});

describe("a chat that goes on in a new thread", () => {
  test("nothing happens before there is enough to matter", async () => {
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok")]);
    expect(await swap(new OldRecordings(300), "a", ["m1"])).toBeNull();
    expect(codex.calls).not.toContain("thread/fork");
  });

  test("the message that is about to go out counts too", async () => {
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok 1")]);
    await codex.turn("a", "t2", "m2", [await say("2", 60, "two"), answer("ok 2")]);
    const recordings = new OldRecordings(300);
    expect(await swap(recordings, "a", ["m1", "m2"], [], 40)).toBeNull();
    expect(await swap(recordings, "a", ["m1", "m2"], [], 41)).toMatchObject({ swapped: 1 });
    const data = wav(41).split("base64,")[1]!;
    expect(
      promptSeconds([
        { type: "text", text: "listen" },
        { type: "audio", mimeType: "audio/wav", data },
      ]),
    ).toBeCloseTo(41, 1);
  });

  test("a running turn takes a recording only while there is room for it", async () => {
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok 1")]);
    const recordings = new OldRecordings(300);
    // The message that starts the turn is not in the chat's file yet, and counts all the same.
    expect(await swap(recordings, "a", ["m1"], [], 50)).toBeNull();
    expect(await recordings.fits(codex, "a", 50)).toBe(true);
    expect(await recordings.fits(codex, "a", 51)).toBe(false);
    await recordings.took(codex, "a", 30);
    expect(await recordings.fits(codex, "a", 20)).toBe(true);
    expect(await recordings.fits(codex, "a", 21)).toBe(false);
    // Once Codex wrote both down they are not counted twice.
    await codex.turn("a", "t2", "m2", [await say("2", 50, "two"), await say("3", 30, "three")]);
    expect(await recordings.fits(codex, "a", 20)).toBe(true);
    expect(await recordings.fits(codex, "a", 21)).toBe(false);
  });

  test("less stays sound when the next message needs the room", async () => {
    await codex.create("a");
    for (const n of ["1", "2", "3", "4"])
      await codex.turn("a", `t${n}`, `m${n}`, [await say(n, 45, n), answer("ok")]);
    const swapped = await swap(new OldRecordings(300), "a", ["m1", "m2", "m3", "m4"], [], 250);
    expect(swapped).toMatchObject({ swapped: 3 });
    expect(swapped!.seconds).toBeCloseTo(45, 1);
  });

  test("the limit is Codex's own, less half a minute", () => {
    expect(CODEX_SOUND_SECONDS).toBeCloseTo(1398.1, 1);
    expect(SWAP_ABOVE_SECONDS).toBe(1368);
  });

  test("the sound is counted as it comes, also after Codex dropped some", async () => {
    const recordings = new OldRecordings();
    const count = async () => Math.round((await recordings.sound(codex, "a")) ?? -1);
    await codex.create("a");
    expect(await count()).toBe(0);
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok 1")]);
    expect(await count()).toBe(200);
    expect(await count()).toBe(200);
    await codex.turn("a", "t2", "m2", [await say("2", 100, "two"), answer("ok 2")]);
    expect(await count()).toBe(300);
    await codex.compact("a", [await say("2", 100, "two"), answer("ok 2")]);
    expect(await count()).toBe(100);
    const { path } = codex.threads.get("a")!;
    const line = JSON.stringify({ type: "response_item", payload: await say("3", 50, "three") });
    await appendFile(path, line.slice(0, 500));
    expect(await count()).toBe(100);
    await appendFile(path, `${line.slice(500)}\n`);
    expect(await count()).toBe(150);
  });

  test("the chat says what happened", () => {
    expect(writtenOutNotice({ swapped: 12, seconds: 410 })).toBe(
      "The 12 oldest recordings are text for the model now. It still hears the newest 7 minutes.",
    );
    expect(writtenOutNotice({ swapped: 1, seconds: 65 })).toBe(
      "The oldest recording is text for the model now. It still hears the newest 1 minute.",
    );
    expect(writtenOutNotice({ swapped: 3, seconds: 25.4 })).toBe(
      "The 3 oldest recordings are text for the model now. It still hears the newest 25 seconds.",
    );
    expect(writtenOutNotice({ swapped: 3, seconds: 0.3 })).toContain("the newest 1 second.");
    expect(writtenOutNotice({ swapped: 3, seconds: 0 })).toBe(
      "The recordings so far are text for the model now. It still hears new ones.",
    );
  });

  test("older recordings become words; the chat, its messages and rewind stay whole", async () => {
    const recordings = new OldRecordings(300);
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok 1")]);
    await codex.turn("a", "t2", "m2", [await say("2", 150, "two"), answer("ok 2")]);
    const first = await swap(recordings, "a", ["m1", "m2"]);
    expect(first).toMatchObject({ threadId: "fork-1", swapped: 1 });
    const read = texts(await readModelItems(codex, "fork-1"));
    expect(read.filter((text) => text === "(sound)")).toHaveLength(1);
    expect(read.join(" ")).toContain("mistakes: one]");
    expect(read.join(" ")).not.toContain("environment_context");
    expect(await shown("fork-1", first!.prefixes)).toEqual(["m1", "m2"]);

    // It goes on, and later the same happens again.
    await codex.turn("fork-1", "t3", "m3", [await say("3", 200, "three"), answer("ok 3")]);
    const second = await swap(recordings, "fork-1", ["m1", "m2", "m3"], first!.prefixes);
    expect(second).toMatchObject({ threadId: "fork-2", swapped: 1 });
    const later = texts(await readModelItems(codex, "fork-2")).join(" ");
    for (const part of ["mistakes: one]", "ok 1", "mistakes: two]", "ok 2", "(sound)", "ok 3"])
      expect(later.split(part)).toHaveLength(2);
    expect(await shown("fork-2", second!.prefixes)).toEqual(["m1", "m2", "m3"]);

    // The pointers survive being saved, and lead to the thread that had each message as sound.
    const saved = CodexRewindPrefixes.parse(JSON.parse(JSON.stringify(second!.prefixes)));
    expect(sourceOf("fork-2", saved, 0)).toEqual({ threadId: "a", prefixes: [] });
    expect(sourceOf("fork-2", saved, 2)).toEqual({ threadId: "fork-1", prefixes: [saved[0]] });
    expect(sourceOf("fork-2", saved, 3).threadId).toBe("fork-2");
  });

  test("a chat whose recordings Codex already dropped is read from there", async () => {
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 200, "one"), answer("ok 1")]);
    const [one, two] = [await say("1", 200), await say("2", 200, "two")];
    await codex.compact("a", [
      { type: "additional_tools", role: "developer" },
      one,
      answer("ok 1"),
      two,
      answer("ok 2"),
    ]);
    const items = await readModelItems(codex, "a");
    expect(items).toEqual([one, answer("ok 1"), two, answer("ok 2")]);
  });

  test("a chat in the middle of a tool call is left alone", async () => {
    await codex.create("a");
    await codex.turn("a", "t1", "m1", [await say("1", 400, "one"), answer("ok 1")]);
    await codex.turn("a", "t2", "m2", [
      await say("2", 10, "two"),
      { type: "function_call", call_id: "c" },
    ]);
    await expect(swap(new OldRecordings(300), "a", ["m1", "m2"])).rejects.toThrow(
      "cannot be moved",
    );
    expect(codex.calls).not.toContain("thread/fork");
  });
});

test("the agent's choice wins over its workspace's; seven minutes otherwise", () => {
  expect(resolveHearLast({}, {})).toBe(7);
  expect(resolveHearLast({}, { "ypaseo.hear-last": 10 })).toBe(10);
  expect(resolveHearLast({ "ypaseo.hear-last": "3" }, { "ypaseo.hear-last": 10 })).toBe(3);
  expect(resolveHearLast({ "ypaseo.hear-last": "all" }, null)).toBe("all");
  expect(resolveHearLast({ "ypaseo.hear-last": "default" }, null)).toBe(7);
  expect(resolveHearLast({ "ypaseo.hear-last": "99" }, null)).toBe(7);
});
