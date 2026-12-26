import { expect, it } from "vitest";
import { nextRevealed, REVEAL_STEP } from "./gradual-reveal";

it("adds a few rows per step and ends with all of them", () => {
  const steps = [];
  let revealed: number | "all" = 0;
  while (revealed !== "all") {
    revealed = nextRevealed(revealed, 35);
    steps.push(revealed);
  }
  expect(steps).toEqual([REVEAL_STEP, 2 * REVEAL_STEP, 3 * REVEAL_STEP, "all"]);
});
