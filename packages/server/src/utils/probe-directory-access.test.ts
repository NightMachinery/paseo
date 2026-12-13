import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";

import { probeDirectoryAccess } from "./probe-directory-access.js";

const cleanupPaths: string[] = [];

afterEach(() => {
  for (const target of cleanupPaths.splice(0)) rmSync(target, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "probe-directory-access-"));
  cleanupPaths.push(dir);
  return dir;
}

describe("probeDirectoryAccess", () => {
  test("reports a directory that opens as reachable", async () => {
    expect(await probeDirectoryAccess(scratch(), { timeoutMs: 10_000 })).toBe("reachable");
  });

  test("reports a missing path as missing", async () => {
    const target = path.join(scratch(), "absent");
    expect(await probeDirectoryAccess(target, { timeoutMs: 10_000 })).toBe("missing");
  });

  // Opening a FIFO with no writer blocks forever, as a read on a volume behind
  // an unanswered privacy prompt or a dead mount does.
  test.skipIf(process.platform === "win32")(
    "gives up on a path whose open never returns, without blocking this process",
    async () => {
      const fifo = path.join(scratch(), "never-answers");
      execFileSync("mkfifo", [fifo]);
      let ticks = 0;
      const ticker = setInterval(() => (ticks += 1), 10);
      const started = Date.now();
      const access = await probeDirectoryAccess(fifo, { timeoutMs: 1_000 });
      clearInterval(ticker);
      expect(access).toBe("timeout");
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(ticks).toBeGreaterThan(10);
    },
  );
});
