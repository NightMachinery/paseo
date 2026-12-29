import { expect, it } from "vitest";
import { roomFor } from "./exercise-room";

// 700 high, 80 under the header, 300 lifted away by the keyboard: 380 to 700 can be seen.
const chat = { listHeight: 700, header: 80, keyboard: 300 };
const at = (top: number, height = 200) => ({
  ...chat,
  top,
  bottom: top + height,
  boxBottom: top + 100,
});

it("leaves an exercise alone that the open keyboard does not push away", () => {
  expect(roomFor(at(450))).toEqual({ lower: 0, scroll: 0, fits: true });
  expect(roomFor({ ...at(120), keyboard: 0 })).toEqual({ lower: 0, scroll: 0, fits: true });
});

it("lowers the chat until the exercise is below the header", () => {
  expect(roomFor(at(250))).toMatchObject({ lower: 162, scroll: 0 });
  // Never lower than the chat was before the keyboard opened.
  expect(roomFor(at(40)).lower).toBe(300);
});

it("scrolls to one that is below the screen", () => {
  expect(roomFor(at(650))).toMatchObject({ lower: 0, scroll: 158 });
});

it("shows the box of an exercise that is too high for the room", () => {
  const { lower, scroll, fits } = roomFor({ ...at(100, 600), boxBottom: 500 });
  expect(fits).toBe(false);
  expect(scroll).toBe(0);
  expect(500 + lower).toBeLessThanOrEqual(692);
  expect(500 + lower).toBeGreaterThan(412);
});
