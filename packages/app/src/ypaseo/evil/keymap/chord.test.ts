import { describe, expect, it } from "vitest";
import {
  ChordSyntaxError,
  isModifiedStroke,
  normalizeChord,
  normalizeStroke,
  strokeFromEvent,
  type StrokeEvent,
} from "./chord";

function keydown(partial: Partial<StrokeEvent> & { key: string; code: string }): StrokeEvent {
  return { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...partial };
}

describe("normalizeStroke", () => {
  it("orders modifiers C- M- s- S- and spells named keys as Doom does", () => {
    expect(normalizeStroke("M-C-x")).toBe("C-M-x");
    expect(normalizeStroke("Ctrl+x")).toBe("C-x");
    expect(normalizeStroke("alt+x")).toBe("M-x");
    expect(normalizeStroke("spc")).toBe("SPC");
    expect(normalizeStroke("Backspace")).toBe("DEL");
    expect(normalizeStroke("pgdown")).toBe("<next>");
    expect(normalizeStroke("f5")).toBe("<f5>");
    expect(normalizeStroke("S-TAB")).toBe("S-TAB");
  });

  it("writes a shifted letter as its capital", () => {
    expect(normalizeStroke("S-g")).toBe("G");
    expect(normalizeStroke("G")).toBe("G");
    expect(normalizeStroke("C-S-a")).toBe("C-A");
  });

  it("rejects malformed strokes", () => {
    expect(() => normalizeStroke("S-/")).toThrow(ChordSyntaxError);
    expect(() => normalizeStroke("S-SPC")).toThrow(ChordSyntaxError);
    expect(() => normalizeStroke("C-C-x")).toThrow(ChordSyntaxError);
    expect(() => normalizeStroke("foo")).toThrow(ChordSyntaxError);
  });
});

describe("normalizeChord", () => {
  it("normalizes each stroke", () => {
    expect(normalizeChord("SPC b Ctrl+n")).toEqual(["SPC", "b", "C-n"]);
  });

  it("rejects empty chords, double spaces and too many strokes", () => {
    expect(() => normalizeChord("")).toThrow(ChordSyntaxError);
    expect(() => normalizeChord("g  t")).toThrow(ChordSyntaxError);
    expect(() => normalizeChord("a b c d e")).toThrow(ChordSyntaxError);
  });
});

describe("isModifiedStroke", () => {
  it("is true only for Control, Meta and Super", () => {
    expect(isModifiedStroke("C-c")).toBe(true);
    expect(isModifiedStroke("M-x")).toBe(true);
    expect(isModifiedStroke("s-k")).toBe(true);
    expect(isModifiedStroke("G")).toBe(false);
    expect(isModifiedStroke("SPC")).toBe(false);
  });
});

describe("strokeFromEvent", () => {
  it("ignores lone modifiers", () => {
    expect(strokeFromEvent(keydown({ key: "Shift", code: "ShiftLeft", shiftKey: true }))).toBe(
      null,
    );
  });

  it("reads letters from the physical key, so a non-Latin layout still runs j", () => {
    expect(strokeFromEvent(keydown({ key: "ت", code: "KeyJ" }))).toBe("j");
    expect(strokeFromEvent(keydown({ key: "о", code: "KeyJ", shiftKey: true }))).toBe("J");
  });

  it("trusts a typed ASCII character: Caps Lock, synthetic capitals and Dvorak", () => {
    expect(strokeFromEvent(keydown({ key: "J", code: "KeyJ" }))).toBe("J");
    expect(strokeFromEvent(keydown({ key: "h", code: "KeyJ" }))).toBe("h");
    expect(strokeFromEvent(keydown({ key: "/", code: "Digit7", shiftKey: true }))).toBe("/");
  });

  it("reads macOS Option chords by physical key, not the character Option types", () => {
    expect(strokeFromEvent(keydown({ key: "≈", code: "KeyX", altKey: true }))).toBe("M-x");
  });

  it("spells named keys and keeps Shift on them", () => {
    expect(strokeFromEvent(keydown({ key: " ", code: "Space" }))).toBe("SPC");
    expect(strokeFromEvent(keydown({ key: "Escape", code: "Escape" }))).toBe("ESC");
    expect(strokeFromEvent(keydown({ key: "Tab", code: "Tab", shiftKey: true }))).toBe("S-TAB");
    expect(strokeFromEvent(keydown({ key: "Backspace", code: "Backspace" }))).toBe("DEL");
  });

  it("writes shifted punctuation as the character", () => {
    expect(strokeFromEvent(keydown({ key: "?", code: "Slash", shiftKey: true }))).toBe("?");
    expect(strokeFromEvent(keydown({ key: "[", code: "BracketLeft", ctrlKey: true }))).toBe("C-[");
  });

  it("falls back to the key for a synthetic event without a code", () => {
    expect(strokeFromEvent(keydown({ key: "j", code: "" }))).toBe("j");
  });
});
