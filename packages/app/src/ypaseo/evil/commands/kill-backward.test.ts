import { describe, expect, it } from "vitest";
import { killBackwardStart } from "./kill-backward";

function kill(text: string): string {
  return text.slice(0, killBackwardStart(text, text.length));
}

describe("killBackwardStart", () => {
  it("deletes the blanks, the line break, or the word or punctuation run", () => {
    expect(kill("foo bar   ")).toBe("foo bar");
    expect(kill("foo\n")).toBe("foo");
    expect(kill("foo.bar")).toBe("foo.");
    expect(kill("foo..")).toBe("foo");
    expect(kill("foo bar")).toBe("foo ");
    expect(kill("héllo wörld")).toBe("héllo ");
    expect(kill("سلام دنیا")).toBe("سلام ");
  });

  it("never crosses the start of the line", () => {
    expect(kill("a\nbar")).toBe("a\n");
    expect(kill("a\n..")).toBe("a\n");
    expect(killBackwardStart("", 0)).toBe(0);
    expect(killBackwardStart("foo bar", 3)).toBe(0);
  });
});
