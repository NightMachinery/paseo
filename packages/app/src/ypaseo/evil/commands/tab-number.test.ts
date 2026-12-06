import { describe, expect, it } from "vitest";
import { tabNumberFeedback, tabNumberTarget } from "./tab-number";

describe("tabNumberTarget", () => {
  it("counts tabs from 1, as Vim's count on gt does", () => {
    expect(tabNumberTarget(1, 3)).toEqual({ index: 1, clamped: false });
    expect(tabNumberTarget(3, 3)).toEqual({ index: 3, clamped: false });
  });

  it("goes to the last tab when the count is past it", () => {
    expect(tabNumberTarget(9, 3)).toEqual({ index: 3, clamped: true });
  });

  it("finds nothing in a pane without tabs", () => {
    expect(tabNumberTarget(2, 0)).toBeNull();
  });
});

describe("tabNumberFeedback", () => {
  it("is silent when the count landed and says how many tabs there are otherwise", () => {
    expect(tabNumberFeedback({ index: 2, clamped: false })).toBeNull();
    expect(tabNumberFeedback({ index: 3, clamped: true })).toBe("Only 3 tabs: went to the last");
    expect(tabNumberFeedback({ index: 1, clamped: true })).toBe("Only 1 tab: went to it");
  });
});
