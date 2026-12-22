import { describe, expect, it } from "vitest";
import { HINT_FAMILIES } from "../commands/hint-family";
import { hintColors, luminance, mix, type RGB } from "./hint-colors";

describe("hint contrast", () => {
  for (const [base, text, muted] of [
    ["#ffffff", "#1a1a1e", "#71717a"],
    ["#181B1A", "#fafafa", "#A1A5A4"],
    ["#777777", "#888888", "#999999"],
  ]) {
    it.each(HINT_FAMILIES)("keeps %s legible on " + base, (family) => {
      const colors = hintColors({ base, text, muted }, family);
      const extremes: RGB[] = [
        [0, 0, 0],
        [255, 255, 255],
      ];
      for (const bg of extremes) {
        const fill = luminance(mix(bg, colors.fill, 0.8));
        for (const key of ["ink", "prefix", "edge"] as const) {
          const value = luminance(colors[key]);
          const ratio = (Math.max(value, fill) + 0.05) / (Math.min(value, fill) + 0.05);
          expect(ratio).toBeGreaterThanOrEqual(key === "edge" ? 3 : 4.5);
        }
      }
    });
  }
});
