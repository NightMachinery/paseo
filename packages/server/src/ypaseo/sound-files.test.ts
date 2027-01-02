import { readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createSoundFiles } from "./sound-files.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

let directory: string;
beforeEach(async () => {
  directory = await createTempDir("sound-files-", { cleanup: "manual" });
});
afterEach(() => removeTempDir(directory));

const open = (maxBytes = 100) => createSoundFiles({ directory, maxBytes });
const sound = (text: string) => Buffer.from(text);
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

it("drops what was unused for longest, also after a restart", async () => {
  const files = open(10);
  for (const key of ["one", "two"]) {
    await files.write(key, sound("12345"));
    await pause();
  }
  await files.read("one");
  const later = open(10);
  await later.write("three", sound("12345"));
  expect(["one", "two", "three"].map((key) => later.has(key))).toEqual([true, false, true]);
  expect(await readdir(directory)).toHaveLength(2);
  const smaller = open(5);
  await smaller.load();
  expect(["one", "three"].map((key) => smaller.has(key))).toEqual([false, true]);
});

it("never takes a half-written file for a sound, and clears it away", async () => {
  const files = open();
  await files.write("whole", sound("whole"));
  await writeFile(join(directory, "abc-123.part"), "ha");
  await open().load();
  expect(await readdir(directory)).toHaveLength(1);
});

it("leaves nothing behind when it cannot write, and recovers from an emptied folder", async () => {
  const files = open();
  await files.write("a", sound("a"));
  await removeTempDir(directory);
  await writeFile(directory, "in the way");
  await expect(files.write("b", sound("b"))).rejects.toThrow();
  expect(files.has("b")).toBe(false);
  expect(await files.read("a")).toBeNull();
  expect(files.has("a")).toBe(false);
  await rm(directory);
  await files.write("a", sound("new"));
  expect((await files.read("a"))?.toString()).toBe("new");
});
