import { describe, expect, it } from "vitest";
import {
  addFailedDictation,
  failedDictationTokens,
  keepMarksWhole,
  placeTranscript,
  removeFailedDictations,
} from "./token";

const recording = { id: "msg_1766900000000_k3f9x2a1b", durationMs: 12_400 };
const MARK = "[voice k3f9x2a1b 0:12, failed]";
const plain = { enabled: false, prefix: "", suffix: "", mergeConsecutive: true };

describe("the mark of a failed dictation", () => {
  it("goes where the words would have gone, once", () => {
    expect(addFailedDictation("", recording)).toBe(`${MARK} `);
    const text = addFailedDictation("First look at", recording);
    expect(text).toBe(`First look at ${MARK} `);
    expect(addFailedDictation(text, recording)).toBe(text);
    expect(failedDictationTokens(text)).toEqual([
      { key: "k3f9x2a1b", start: 14, end: 14 + MARK.length },
    ]);
  });

  it("gives its place to the transcript", () => {
    const text = `First ${MARK} then stop.`;
    expect(placeTranscript(text, "k3f9x2a1b", "the red one", plain)).toBe(
      "First the red one then stop.",
    );
    expect(placeTranscript(text, "k3f9x2a1b", "the red one")).toBe(
      "First\n```speech-to-text\nthe red one\n```\nthen stop.",
    );
    expect(placeTranscript(MARK, "k3f9x2a1b", "use ```")).toBe(
      "````speech-to-text\nuse ```\n````\n",
    );
    expect(placeTranscript("It was removed.", "k3f9x2a1b", "words")).toBe("It was removed.");
  });

  it("leaves no double space when it is removed", () => {
    expect(removeFailedDictations(`One ${MARK} two`)).toBe("One two");
    expect(removeFailedDictations(`${MARK} two`)).toBe("two");
    expect(removeFailedDictations(`One ${MARK}`, ["other"])).toBe(`One ${MARK}`);
  });
});

describe("editing around a mark", () => {
  const text = `One ${MARK} two`;
  const end = 4 + MARK.length;

  it("deletes it whole", () => {
    const backspace = text.slice(0, end - 1) + text.slice(end);
    expect(keepMarksWhole(text, backspace)).toEqual({ text: "One  two", caret: 4 });
    const selection = `${text.slice(0, 10)}wo`;
    expect(keepMarksWhole(text, selection)).toEqual({ text: "One wo", caret: 4 });
  });

  it("types after it instead of into it", () => {
    expect(keepMarksWhole(text, `${text.slice(0, 9)}x${text.slice(9)}`)).toEqual({
      text: `One ${MARK}x two`,
      caret: end + 1,
    });
  });

  it("leaves every other edit alone", () => {
    for (const next of [`${text}!`, `x${text}`, `One x${MARK} two`, "One  two", "", text]) {
      expect(keepMarksWhole(text, next)).toBeNull();
    }
    expect(keepMarksWhole("no mark", "no marks")).toBeNull();
  });
});
