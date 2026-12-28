import { expect, test } from "vitest";
import { join, split } from "./command-line.js";

test("round trips arbitrary command arguments", () => {
  for (const argv of [
    [],
    [""],
    ["a b", "a'b", '"', "\\", "", "a\nb", "\t", "'\\\""],
    ["", " ", "\r\n", "$HOME", "|", "a\u00a0b"],
  ]) {
    expect(split(join(argv))).toEqual(argv);
  }
});

test("keeps the CLI quoting and escape rules without shell expansion", () => {
  expect(split(`cmd 'a b' "" one\\ two "x\\q" $HOME | tail`)).toEqual([
    "cmd",
    "a b",
    "",
    "one two",
    "x\\q",
    "$HOME",
    "|",
    "tail",
  ]);
  expect(() => split("cmd '")).toThrow("Unclosed command quote");
  expect(() => split("cmd \\")).toThrow("Unfinished command escape");
});
