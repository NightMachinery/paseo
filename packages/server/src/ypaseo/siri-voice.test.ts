import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import { expect, it } from "vitest";
import { createSiriVoices } from "./siri-voice.js";

class FakeWriter extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  kill() {
    this.killed = true;
  }
  texts(): string[] {
    const written: string = this.stdin.read()?.toString() ?? "";
    const lines = written.split("\n").filter(Boolean);
    return lines.map((line) => (JSON.parse(line) as { text: string }).text);
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

function fakeSiri(options: { idleMs?: number; timeoutMs?: number } = {}) {
  const writers: FakeWriter[] = [];
  const start = () => {
    writers.push(new FakeWriter());
    return writers.at(-1) as unknown as ChildProcess;
  };
  const voices = createSiriVoices({ start, ...options });
  const write = (text: string) => voices.write({ text, voice: "v", slow: true, path: "/x.m4a" });
  return { writers, write };
}

it("gives one process one text at a time", async () => {
  const { writers, write } = fakeSiri();
  const both = [write("eins"), write("...")];
  await settled();
  expect(writers[0]!.texts()).toEqual(["eins"]);
  writers[0]!.stdout.write('{"sound":true}\n');
  await settled();
  expect(writers[0]!.texts()).toEqual(["..."]);
  writers[0]!.stdout.write('{"sound":false}\n');
  expect(await Promise.all(both)).toEqual([true, false]);
  expect(writers).toHaveLength(1);
});

it("reports a process that died or hangs, and goes on with a new one", async () => {
  const { writers, write } = fakeSiri({ timeoutMs: 40 });
  const died = write("eins");
  const hung = write("zwei");
  await settled();
  writers[0]!.stderr.write("execution error: boom\nmore");
  await settled();
  writers[0]!.emit("close", 1);
  await expect(died).rejects.toThrow("boom");
  await expect(hung).rejects.toThrow("too long");
  expect(writers[1]!.killed).toBe(true);
  void write("drei").catch(() => {});
  await settled();
  expect(writers[2]!.texts()).toEqual(["drei"]);
});

it("lets an unused process go by closing its input", async () => {
  const { writers, write } = fakeSiri({ idleMs: 20 });
  const first = write("eins");
  await settled();
  writers[0]!.stdout.write('{"sound":true}\n');
  await first;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(writers[0]!.stdin.writableEnded).toBe(true);
});
