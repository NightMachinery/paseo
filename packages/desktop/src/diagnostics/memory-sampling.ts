import { getHeapStatistics } from "node:v8";
import { app } from "electron";

const SAMPLE_INTERVAL_MS = 5 * 60 * 1000;
const HEAP_PRESSURE_THRESHOLD = 0.75;

type MemoryMetric = Pick<Electron.ProcessMetric, "type" | "pid"> & {
  memory: Pick<Electron.ProcessMetric["memory"], "workingSetSize">;
};

type Heap = Pick<
  ReturnType<typeof getHeapStatistics>,
  "used_heap_size" | "total_heap_size" | "heap_size_limit"
>;

export function isUnderHeapPressure(heap: Heap): boolean {
  return heap.used_heap_size > heap.heap_size_limit * HEAP_PRESSURE_THRESHOLD;
}

export function formatMemorySample(
  main: NodeJS.MemoryUsage,
  heap: Heap,
  processes: MemoryMetric[],
): string {
  return JSON.stringify({
    mainBytes: main,
    v8Bytes: {
      used: heap.used_heap_size,
      total: heap.total_heap_size,
      limit: heap.heap_size_limit,
    },
    processes: processes.map(({ type, pid, memory }) => ({
      type,
      pid,
      workingSetKiB: memory.workingSetSize,
    })),
  });
}

export function startMemorySampling(
  log: Pick<Console, "info" | "warn">,
  writeHeapPressureReport: (() => void) | undefined,
): void {
  let wasUnderPressure = false;
  function sample(): void {
    try {
      const heap = getHeapStatistics();
      log.info(`[memory] ${formatMemorySample(process.memoryUsage(), heap, app.getAppMetrics())}`);
      const isUnderPressure = isUnderHeapPressure(heap);
      if (isUnderPressure) {
        log.warn("[memory] main V8 heap use exceeds 75% of its limit", {
          usedBytes: heap.used_heap_size,
          limitBytes: heap.heap_size_limit,
        });
        if (!wasUnderPressure) writeHeapPressureReport?.();
      }
      wasUnderPressure = isUnderPressure;
    } catch (error) {
      log.warn("[memory] could not sample process memory", error);
    }
  }
  sample();
  setInterval(sample, SAMPLE_INTERVAL_MS).unref();
}
