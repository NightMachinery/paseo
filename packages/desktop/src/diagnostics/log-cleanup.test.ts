import { dirname, basename, join } from "node:path";
import { expect, test } from "vitest";
import { cleanDiagnosticLogs } from "./log-cleanup.js";

const day = 86_400_000;
const now = 40 * day;
const logs = join(process.cwd(), "test-logs");
const crashDumps = join(logs, "Crashpad");
const main = join(logs, "main.log");
const chromium = join(logs, "chromium.log");
const paths = { logs, crashDumps, activeLogs: [main, chromium] };

function fakeDisk(
  entries: {
    path: string;
    size: number;
    age: number;
    changes?: boolean;
    symlink?: boolean;
    target?: string;
  }[],
) {
  const files = new Map(entries.map((entry, ino) => [entry.path, { ...entry, ino }]));
  const directories = new Map<string, Set<string>>();
  for (const entry of entries) {
    for (let path = entry.path; path !== dirname(path); path = dirname(path)) {
      const parent = dirname(path);
      const children = directories.get(parent) ?? new Set<string>();
      children.add(basename(path));
      directories.set(parent, children);
    }
  }
  const removed: string[] = [];
  const seen = new Set<string>();
  return {
    removed,
    list: (path: string) => [...directories.get(path)!],
    stat(path: string, followLinks = false) {
      const entry = files.get(path);
      const file = followLinks && entry?.target ? files.get(entry.target) : entry;
      if (!file && !directories.has(path)) return;
      const changed = file?.changes && seen.has(path);
      seen.add(path);
      const mtimeMs = now - (file?.age ?? 0) * day;
      return {
        isFile: () => Boolean(file && !file.symlink),
        isDirectory: () => directories.has(path),
        size: (file?.size ?? 0) + (changed ? 1 : 0),
        mtimeMs,
        ctimeMs: mtimeMs,
        dev: 1,
        ino: file?.ino ?? -1,
      };
    },
    remove(path: string) {
      removed.push(path);
      files.delete(path);
    },
  };
}

test("deletes expired logs, reports, and dumps even under budget", () => {
  const oldLog = join(logs, "main.old.log");
  const oldReport = join(logs, "reports", "old.json");
  const oldDump = join(crashDumps, "completed", "old.dmp");
  const fs = fakeDisk([
    { path: oldLog, size: 40, age: 31 },
    { path: oldReport, size: 30, age: 32 },
    { path: oldDump, size: 20, age: 33 },
    { path: join(logs, "reports", "boundary.json"), size: 10, age: 30 },
    { path: join(crashDumps, "settings.dat"), size: 40, age: 35 },
    { path: join(logs, "linked.log"), size: 50, age: 35, symlink: true },
  ]);
  expect(cleanDiagnosticLogs(paths, now, fs)).toEqual({
    removedLogs: 2,
    removedDumps: 1,
    freedBytes: 90,
    remainingBytes: 10,
    errors: 0,
  });
  expect(fs.removed).toEqual([oldDump, oldReport, oldLog]);
});

test("counts active files and prunes both roots oldest-first to get below 200 MB", () => {
  const archive = join(logs, "chromium.log.old");
  const dump = join(crashDumps, "pending", "old.dmp");
  const fs = fakeDisk([
    { path: main, size: 65_000_000, age: 35 },
    { path: chromium, size: 50_000_000, age: 35 },
    { path: dump, size: 25_000_000, age: 10 },
    { path: archive, size: 25_000_000, age: 11 },
    { path: join(crashDumps, "new", "writing.dmp"), size: 55_000_000, age: 36 },
    { path: join(logs, "reports", "fresh.json"), size: 30_000_000, age: 1 },
  ]);
  const result = cleanDiagnosticLogs(paths, now, fs);
  expect(fs.removed).toEqual([archive, dump, join(logs, "reports", "fresh.json")]);
  expect(result).toEqual({
    removedLogs: 2,
    removedDumps: 1,
    freedBytes: 80_000_000,
    remainingBytes: 170_000_000,
    errors: 0,
  });
});

test("leaves files that change while it scans and reports when active files exceed the budget", () => {
  const fs = fakeDisk([
    { path: main, size: 205_000_000, age: 39 },
    { path: join(logs, "reports", "changing.json"), size: 5, age: 31, changes: true },
    { path: join(crashDumps, "new", "writing.dmp"), size: 50, age: 1 },
  ]);
  expect(cleanDiagnosticLogs(paths, now, fs)).toEqual({
    removedLogs: 0,
    removedDumps: 0,
    freedBytes: 0,
    remainingBytes: 205_000_056,
    errors: 0,
  });
  expect(fs.removed).toEqual([]);
});

test("protects the real file when a configured active log path is a symlink", () => {
  const link = join(logs, "linked-chromium.log");
  const fs = fakeDisk([
    { path: chromium, size: 10, age: 31 },
    { path: link, size: 0, age: 31, symlink: true, target: chromium },
  ]);
  expect(cleanDiagnosticLogs({ ...paths, activeLogs: [link] }, now, fs)).toEqual({
    removedLogs: 0,
    removedDumps: 0,
    freedBytes: 0,
    remainingBytes: 10,
    errors: 0,
  });
  expect(fs.removed).toEqual([]);
});
