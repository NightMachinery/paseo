import { describe, expect, it } from "vitest";
import {
  cursorStart,
  moveCursor,
  positionText,
  resolveCursor,
  type ListSnapshot,
} from "./list-motion";

// Three sections: a (rows 0-2), b (3-4), c (5-7).
const LIST: ListSnapshot = {
  keys: ["a1", "a2", "a3", "b1", "b2", "c1", "c2", "c3"],
  sections: ["a", "a", "a", "b", "b", "c", "c", "c"],
};

function move(from: number, motion: Parameters<typeof moveCursor>[0]["motion"], count = 1) {
  return moveCursor({ list: LIST, from, motion, count, halfPage: 3 });
}

describe("list motion", () => {
  it("moves by rows with counts and stops at the ends", () => {
    expect(move(0, "down")).toBe(1);
    expect(move(1, "down", 3)).toBe(4);
    expect(move(6, "down", 5)).toBe(7);
    expect(move(2, "up", 9)).toBe(0);
  });

  it("goes to the first and last rows", () => {
    expect(move(4, "first")).toBe(0);
    expect(move(1, "last")).toBe(7);
  });

  it("moves half a page, times the count", () => {
    expect(move(0, "half-down")).toBe(3);
    expect(move(0, "half-down", 2)).toBe(6);
    expect(move(7, "half-up")).toBe(4);
    expect(moveCursor({ list: LIST, from: 2, motion: "half-down", count: 1, halfPage: 0 })).toBe(3);
  });

  it("jumps between sections, like } and { between paragraphs", () => {
    expect(move(0, "section-next")).toBe(3);
    expect(move(1, "section-next", 2)).toBe(5);
    expect(move(6, "section-next")).toBe(7);
    expect(move(4, "section-prev")).toBe(3);
    expect(move(3, "section-prev")).toBe(0);
    expect(move(5, "section-prev", 2)).toBe(0);
    expect(move(0, "section-prev")).toBe(0);
  });

  it("starts at an end when there is no cursor yet", () => {
    expect(move(-1, "down")).toBe(0);
    expect(move(-1, "up")).toBe(7);
    expect(move(-1, "section-prev")).toBe(7);
  });

  it("has nowhere to go in an empty list", () => {
    expect(
      moveCursor({
        list: { keys: [], sections: [] },
        from: -1,
        motion: "down",
        count: 1,
        halfPage: 1,
      }),
    ).toBe(-1);
  });
});

describe("the cursor kept by key", () => {
  it("follows its row when rows are added above or reordered", () => {
    const cursor = { key: "b1", index: 3 };
    expect(resolveCursor(LIST, cursor)).toBe(3);
    const grown: ListSnapshot = {
      keys: ["new", ...LIST.keys],
      sections: ["a", ...LIST.sections],
    };
    expect(resolveCursor(grown, cursor)).toBe(4);
    const reordered: ListSnapshot = {
      keys: LIST.keys.toReversed(),
      sections: LIST.sections.toReversed(),
    };
    expect(resolveCursor(reordered, cursor)).toBe(4);
  });

  it("stays near where it was when its row is gone", () => {
    const shrunk: ListSnapshot = { keys: ["a1", "a2"], sections: ["a", "a"] };
    expect(resolveCursor(shrunk, { key: "c3", index: 7 })).toBe(1);
    expect(resolveCursor(LIST, { key: "gone", index: 5 })).toBe(5);
  });

  it("is absent without a cursor or rows", () => {
    expect(resolveCursor(LIST, null)).toBe(-1);
    expect(resolveCursor({ keys: [], sections: [] }, { key: "a1", index: 0 })).toBe(-1);
  });

  it("shows a one-based position", () => {
    expect(positionText(2, 17)).toBe("3/17");
  });
});

describe("where the cursor starts when a list gains its region", () => {
  it("a key goes to the active row and scrolls to it", () => {
    expect(cursorStart(4, { kind: "key" })).toEqual({ index: 4, scroll: true });
    expect(cursorStart(-1, { kind: "key" })).toEqual({ index: 0, scroll: true });
  });

  it("a press goes to the pressed row and never scrolls", () => {
    expect(cursorStart(4, { kind: "press", pressed: 1 })).toEqual({ index: 1, scroll: false });
    expect(cursorStart(4, { kind: "press", pressed: 4 })).toEqual({ index: 4, scroll: false });
  });

  it("a press off the rows goes to the active row without scrolling", () => {
    expect(cursorStart(4, { kind: "press", pressed: -1 })).toEqual({ index: 4, scroll: false });
    expect(cursorStart(-1, { kind: "press", pressed: -1 })).toEqual({ index: 0, scroll: false });
  });
});
