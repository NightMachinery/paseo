import { expect, it } from "vitest";
import type { StreamItem } from "@/types/stream";
import { findReplyStart, lastRow, type SeenRow } from "./reply-start";

const at = (seq?: number) =>
  seq === undefined ? {} : { timelineCursor: { epoch: "e1", seq, anchorSeq: seq } };
const mine = (id: string, seq?: number) =>
  ({ kind: "user_message", id, text: "", timestamp: new Date(0), ...at(seq) }) as StreamItem;
const reply = (id: string, seq?: number) =>
  ({ kind: "assistant_message", id, text: "", timestamp: new Date(0), ...at(seq) }) as StreamItem;
const tool = (id: string) => ({ kind: "tool_call", id, timestamp: new Date(0) }) as StreamItem;
const fromAgent = (id: string) => ({ ...mine(id), sender: { id: "a" } }) as StreamItem;
const seen = (rowId: string, seq: number | null = null): SeenRow => ({
  rowId,
  epoch: seq === null ? null : "e1",
  seq,
});

it("starts at the first text after the reader's own last message", () => {
  const history = [mine("m1"), reply("r1"), mine("m2"), tool("t")];
  expect(findReplyStart([history, []], null)).toBeNull();
  expect(findReplyStart([history, [reply("r2"), tool("t2"), reply("r3")]], null)).toBe("r2");
  expect(findReplyStart([[reply("r0"), reply("r1")]], null)).toBe("r0");
  expect(findReplyStart([[]], null)).toBeNull();
});

it("starts after the last row that was seen, whatever its reply", () => {
  const rows = [mine("m1"), reply("r1"), reply("r2"), tool("t"), reply("r3")];
  expect(findReplyStart([rows], seen("r2"))).toBe("r3");
  expect(findReplyStart([rows], seen("r3"))).toBeNull();
  // The reader wrote again since.
  expect(findReplyStart([[...rows, mine("m2"), reply("r4")]], seen("r1"))).toBe("r4");
});

it("does not take a message from another agent for the reader's own", () => {
  const rows = [mine("m1"), reply("r1"), fromAgent("a"), reply("r2")];
  expect(findReplyStart([rows], null)).toBe("r1");
  expect(findReplyStart([rows], seen("r1"))).toBe("r2");
});

it("finds what was seen by its position after the chat was read afresh", () => {
  const rows = [mine("m1", 1), reply("x", 5), reply("y", 9)];
  expect(findReplyStart([rows], seen("gone", 5))).toBe("y");
  expect(findReplyStart([rows], { ...seen("gone", 5), epoch: "e0" })).toBe("x");
});

it("names the last row there is", () => {
  expect(lastRow([[mine("m1", 1), reply("r1", 4)], []])).toEqual(seen("r1", 4));
  expect(lastRow([[tool("t")]])).toEqual(seen("t"));
  expect(lastRow([[], []])).toBeNull();
});
