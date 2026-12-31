import { expect, it } from "vitest";
import { replyStopOffset } from "./web-stop";

const at = (scrollTop: number, scrollHeight: number) => ({
  scrollTop,
  scrollHeight,
  clientHeight: 300,
});
const place = { rowId: "r", offset: 0 };

it("stops where the line is at the top, once the end is further down", () => {
  expect(replyStopOffset({ container: at(700, 1200), place, rowTop: 900 })).toBeNull();
  expect(replyStopOffset({ container: at(700, 1201), place, rowTop: 900 })).toBeNull();
  expect(replyStopOffset({ container: at(700, 1210), place, rowTop: 900 })).toBe(900);
  const below = { rowId: "r", offset: -56 };
  expect(replyStopOffset({ container: at(700, 1210), place: below, rowTop: 900 })).toBe(844);
  expect(replyStopOffset({ container: at(0, 1210), place: below, rowTop: 10 })).toBe(0);
});

it("goes on to the end from past the line, and without one", () => {
  expect(replyStopOffset({ container: at(901.5, 1210), place, rowTop: 900 })).toBeNull();
  expect(replyStopOffset({ container: at(900, 1210), place, rowTop: 900 })).toBe(900);
  expect(replyStopOffset({ container: at(700, 1210), place, rowTop: undefined })).toBeNull();
});
