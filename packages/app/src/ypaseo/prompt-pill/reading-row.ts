// YPaseo fork: see YPASEO.md ("Prompt pill"). The native transcript's reading position: which
// row sits under the top of the viewport, so the Chat Outline knows the prompt being read.

export interface RowSpan {
  top: number;
  height: number;
}

/**
 * The index of the row under the reading line, for a list that knows its rows' tops and heights
 * in content order (the native transcript's LegendList). It mirrors the web viewport: the first
 * row whose bottom is below the line. Rows are sorted by top, so this is a binary search.
 * Null when there are no rows; the last row when every row ends above the line.
 */
export function readingRowIndex(
  rowCount: number,
  span: (index: number) => RowSpan | undefined,
  readingLine: number,
): number | null {
  if (rowCount <= 0) {
    return null;
  }
  let low = 0;
  let high = rowCount - 1;
  let found = rowCount - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const row = span(mid);
    if (row === undefined) {
      // An unplaced row ends nowhere above the line yet; treat it as below.
      found = mid;
      high = mid - 1;
      continue;
    }
    if (row.top + row.height > readingLine) {
      found = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return found;
}
