import { describe, expect, it } from "vitest";
import { chatSound } from "./use-chat-sound";

describe("the sound a chat holds", () => {
  it("is not shown for a chat without recordings", () => {
    expect(chatSound(undefined, 7)).toBeNull();
    expect(chatSound(0, 7)).toBeNull();
  });

  it("counts up to where the older recordings become text", () => {
    expect(chatSound(684, 7)).toEqual({
      percentage: 50,
      amount: "Recordings: 11:24 of 22:48 min, 11:24 left",
      whenFull: "Then all but the last 7 minutes become text.",
    });
  });

  it("counts up to Codex's own limit when it is left to Codex, and never past it", () => {
    expect(chatSound(1500, "all")).toEqual({
      percentage: 100,
      amount: "Recordings: 23:18 of 23:18 min, 0:00 left",
      whenFull: "Then Codex drops the oldest.",
    });
  });
});
