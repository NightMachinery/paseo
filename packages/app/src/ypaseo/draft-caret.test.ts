// YPaseo fork: see YPASEO.md.
import { beforeEach, describe, expect, it } from "vitest";
import { DRAFT_CARETS_KEY, MAX_DRAFT_CARETS, recallCaret, rememberCaret } from "./draft-caret";

let stored: Map<string, string>;
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
};
const at = (start: number, end = start) => ({ start, end });

describe("the caret of an unsent message", () => {
  beforeEach(() => {
    stored = new Map();
  });

  it("comes back where it was, a selection too, per draft", () => {
    rememberCaret(storage, "a", "ask  please", at(4));
    rememberCaret(storage, "b", "hello world", at(0, 5));
    expect(recallCaret(storage, "a", "ask  please")).toEqual(at(4));
    expect(recallCaret(storage, "b", "hello world")).toEqual(at(0, 5));
  });

  it("goes to the end with none saved, or when the text changed meanwhile", () => {
    expect(recallCaret(storage, "a", "hello")).toEqual(at(5));
    rememberCaret(storage, "a", "hello", at(2));
    expect(recallCaret(storage, "a", "hello there")).toEqual(at(11));
  });

  it("forgets an older caret once the box is left with the caret at the end", () => {
    rememberCaret(storage, "a", "hello", at(2));
    rememberCaret(storage, "a", "hello", at(5));
    expect(recallCaret(storage, "a", "hello")).toEqual(at(5));
    expect(stored.get(DRAFT_CARETS_KEY)).toBe("[]");
  });

  it("keeps the caret when an empty box goes: its draft may still be loading", () => {
    rememberCaret(storage, "a", "hello", at(2));
    rememberCaret(storage, "a", "", at(0));
    expect(recallCaret(storage, "a", "hello")).toEqual(at(2));
  });

  it("keeps the most recently left drafts only", () => {
    for (let i = 0; i <= MAX_DRAFT_CARETS; i++) rememberCaret(storage, `d${i}`, "hello", at(1));
    expect(recallCaret(storage, "d0", "hello")).toEqual(at(5));
    expect(recallCaret(storage, "d1", "hello")).toEqual(at(1));
    expect(recallCaret(storage, `d${MAX_DRAFT_CARETS}`, "hello")).toEqual(at(1));
  });

  it("reads broken storage as empty and survives storage that refuses to write", () => {
    for (const broken of ["{", "{}", '[["a",{"start":-1,"end":2,"length":5}],["a"],3]']) {
      stored.set(DRAFT_CARETS_KEY, broken);
      expect(recallCaret(storage, "a", "hello")).toEqual(at(5));
    }
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => rememberCaret(full, "a", "hello", at(2))).not.toThrow();
  });
});
