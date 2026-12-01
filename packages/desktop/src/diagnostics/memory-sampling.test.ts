import { expect, test } from "vitest";
import { formatMemorySample, isUnderHeapPressure } from "./memory-sampling.js";

const heap = { used_heap_size: 75, total_heap_size: 80, heap_size_limit: 100 };

test("logs a compact memory sample with explicit units", () => {
  const main = { rss: 120, heapTotal: 80, heapUsed: 75, external: 12, arrayBuffers: 4 };
  const line = formatMemorySample(main, heap, [
    { type: "Browser", pid: 123, memory: { workingSetSize: 10 } },
    { type: "Tab", pid: 456, memory: { workingSetSize: 20 } },
  ]);
  expect(line).not.toContain("\n");
  expect(JSON.parse(line)).toEqual({
    mainBytes: main,
    v8Bytes: { used: 75, total: 80, limit: 100 },
    processes: [
      { type: "Browser", pid: 123, workingSetKiB: 10 },
      { type: "Tab", pid: 456, workingSetKiB: 20 },
    ],
  });
});

test("warns only when used heap exceeds 75 percent of its limit", () => {
  expect(isUnderHeapPressure(heap)).toBe(false);
  expect(isUnderHeapPressure({ ...heap, used_heap_size: 76 })).toBe(true);
});
