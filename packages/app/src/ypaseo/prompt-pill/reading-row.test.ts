import { describe, expect, it } from "vitest";
import { readingRowIndex } from "./reading-row";

describe("readingRowIndex", () => {
  const rows = [
    { top: 0, height: 100 },
    { top: 100, height: 50 },
    { top: 150, height: 200 },
  ];
  const span = (index: number) => rows[index];

  it("picks the first row whose bottom clears the reading line", () => {
    expect(readingRowIndex(3, span, 0)).toBe(0);
    expect(readingRowIndex(3, span, 99)).toBe(0);
    expect(readingRowIndex(3, span, 100)).toBe(1);
    expect(readingRowIndex(3, span, 160)).toBe(2);
  });

  it("falls back to the last row past the end, and null without rows", () => {
    expect(readingRowIndex(3, span, 5000)).toBe(2);
    expect(readingRowIndex(0, span, 0)).toBeNull();
  });

  it("treats unplaced rows as below the line", () => {
    expect(readingRowIndex(3, (index) => (index === 2 ? undefined : rows[index]), 120)).toBe(1);
    expect(readingRowIndex(3, (index) => (index === 2 ? undefined : rows[index]), 300)).toBe(2);
  });
});
