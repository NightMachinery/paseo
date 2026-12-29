import { expect, it } from "vitest";
import { cardPressGuard } from "./card-press";

const here = { pageX: 100, pageY: 50 };
const key = { pageX: 0, pageY: 0 };
it("allows repeated taps on a word, but not a different control under the finger", () => {
  let time = 0;
  const press = cardPressGuard(() => time);
  expect(press(1, here)).toBe(true);
  expect(press(1, here)).toBe(true);
  expect(press(1, here)).toBe(true);
  time = 699;
  expect(press(2, { ...here, pageX: 124 })).toBe(false);
  expect(press("slow", here)).toBe(false);
  expect(press("main", here)).toBe(false);
  time = 700;
  expect(press(2, here)).toBe(true);
  expect(press(3, { ...here, pageX: 125 })).toBe(true);
  expect(cardPressGuard(() => time)(2, here)).toBe(true);
});
it("protects the changed action for 700 ms even by key, without slowing other keys", () => {
  let time = 0;
  const press = cardPressGuard(() => time);
  expect(press("main", key)).toBe(true);
  expect(press("main", key, true)).toBe(true);
  expect(press(1, key)).toBe(true);
  expect(press(2, key)).toBe(true);
  time = 699;
  expect(press("main", here)).toBe(false);
  time = 700;
  expect(press("main", here, true)).toBe(true);
  expect(press("main", key)).toBe(false);
});
