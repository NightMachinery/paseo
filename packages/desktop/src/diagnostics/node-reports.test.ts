import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pruneNodeReports } from "./node-reports.js";

test("keeps the newest Node reports and leaves other files alone", () => {
  const directory = mkdtempSync(join(tmpdir(), "paseo-node-reports-"));
  const reports = [1, 2, 3].map((pid) => `report.20261201.180000.${pid}.0.001.json`);
  try {
    for (const [index, name] of reports.entries()) {
      const report = join(directory, name);
      writeFileSync(report, "{}");
      utimesSync(report, index + 1, index + 1);
    }
    writeFileSync(join(directory, "unrelated.json"), "{}");
    pruneNodeReports(directory, 2);
    expect(readdirSync(directory).sort()).toEqual([...reports.slice(1), "unrelated.json"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
