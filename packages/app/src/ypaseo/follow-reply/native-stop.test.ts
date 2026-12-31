// YPaseo fork: see YPASEO.md ("Follow a reply").
import { expect, test } from "vitest";
import { nativeStartPlace } from "./native-stop";

test("a chat opens with a reply's first line below the header, and elsewhere where it was left", () => {
  const reply = { rowId: "a", offset: -56 };
  expect(nativeStartPlace({ startAt: reply, isReplyStart: true }, 115)).toEqual({
    rowId: "a",
    offset: -171,
  });
  const left = { rowId: "b", offset: 12 };
  expect(nativeStartPlace({ startAt: left, isReplyStart: false }, 115)).toEqual(left);
  expect(nativeStartPlace(undefined, 115)).toBeNull();
});
