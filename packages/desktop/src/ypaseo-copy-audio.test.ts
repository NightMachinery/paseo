import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { copyAudioFile } from "./ypaseo-copy-audio.js";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ypaseo-copy-audio-test-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const onMac = process.platform === "darwin";
const bytes = new Uint8Array([82, 73, 70, 70]);

function fileOn(board: string): string {
  return execFileSync(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      'ObjC.import("AppKit"); function run([b]) { return $.NSURL.URLFromPasteboard($.NSPasteboard.pasteboardWithName(b)).path.js; }',
      board,
    ],
    { encoding: "utf8" },
  ).trim();
}

test.runIf(onMac)("puts the recording on the clipboard as a file", async () => {
  const board = `ypaseo-test-${process.pid}`;
  const path = await copyAudioFile({ fileName: "../voice 1.wav", bytes }, { folder, board });
  expect(path.startsWith(`${folder}/`)).toBe(true);
  expect(await readdir(folder)).toEqual(["-voice 1.wav"]);
  expect(new Uint8Array(await readFile(fileOn(board)))).toEqual(bytes);
});

test.runIf(onMac)("removes files that were copied more than a week ago", async () => {
  const old = join(folder, "old.wav");
  await writeFile(old, "x");
  await utimes(old, 1, 1);
  await copyAudioFile(
    { fileName: "new.wav", bytes },
    { folder, board: `ypaseo-test-${process.pid}` },
  );
  expect(await readdir(folder)).toEqual(["new.wav"]);
});

test("refuses what is not a recording", async () => {
  await expect(copyAudioFile({ bytes: "x" }, { folder })).rejects.toThrow("cannot be copied");
});
