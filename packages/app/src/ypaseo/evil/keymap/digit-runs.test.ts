import { describe, expect, it } from "vitest";
import { foldDigitRuns, type FoldableRow } from "./digit-runs";

function workspaceRows(prefix: string, digits: readonly number[]): FoldableRow[] {
  return digits.map((n) => ({
    key: prefix ? `${prefix} ${n}` : `${n}`,
    label: `Workspace ${n} in the sidebar`,
    command: `workspace-${n}`,
  }));
}

describe("foldDigitRuns", () => {
  it("folds SPC 1 to SPC 9 into one row where the run started", () => {
    const rows: FoldableRow[] = [
      { key: "SPC b", label: "tab", command: null },
      ...workspaceRows("SPC", [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      { key: "SPC :", label: "Run a command by name", command: "m-x" },
    ];
    expect(foldDigitRuns(rows)).toEqual([
      { key: "SPC b", label: "tab", command: null },
      { key: "SPC 1..9", label: "Workspace N in the sidebar", command: "workspace-N" },
      { key: "SPC :", label: "Run a command by name", command: "m-x" },
    ]);
  });

  it("folds which-key's single digit keys the same way", () => {
    expect(foldDigitRuns(workspaceRows("", [1, 2, 3])).map((row) => row.key)).toEqual(["1..3"]);
  });

  it("leaves short runs, gaps and rows that differ in more than the number", () => {
    expect(foldDigitRuns(workspaceRows("SPC", [1, 2]))).toHaveLength(2);
    expect(foldDigitRuns(workspaceRows("SPC", [1, 2, 4]))).toHaveLength(3);
    const regions: FoldableRow[] = [
      { key: "SPC w 1", label: "Sidebar", command: "region-sidebar" },
      { key: "SPC w 2", label: "Main", command: "region-main" },
      { key: "SPC w 3", label: "Explorer", command: "region-explorer" },
    ];
    expect(foldDigitRuns(regions)).toEqual(regions);
    const mixed: FoldableRow[] = [
      ...workspaceRows("SPC", [1, 2]),
      { key: "SPC 3", label: "Workspace 3 in the sidebar", command: "other-3" },
    ];
    expect(foldDigitRuns(mixed)).toEqual(mixed);
  });

  it("does not mix runs under different prefixes", () => {
    const rows = [...workspaceRows("SPC", [1, 2, 3]), ...workspaceRows("g", [1, 2, 3])];
    expect(foldDigitRuns(rows).map((row) => row.key)).toEqual(["SPC 1..3", "g 1..3"]);
  });
});
