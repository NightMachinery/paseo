import { describe, expect, it } from "vitest";
import { buildEvilKeymap } from "../engine/runtime.web";
import { readKeyFile } from "./keyfile";
import { STARTER_KEYS } from "./starter-keys";

const COMMENTED = /^(\s*);; ?/;

/** The example groups: runs of ";;" lines inside the top-level map, split by blank lines. */
function exampleGroups(): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  STARTER_KEYS.split("\n").forEach((line, index) => {
    if (COMMENTED.test(line)) {
      current.push(index);
    } else if (current.length > 0) {
      groups.push(current);
      current = [];
    }
  });
  if (current.length > 0) groups.push(current);
  return groups;
}

function uncomment(indices: readonly number[]): string {
  const wanted = new Set(indices);
  return STARTER_KEYS.split("\n")
    .map((line, index) => (wanted.has(index) ? line.replace(COMMENTED, "$1") : line))
    .join("\n");
}

describe("the starter keymap file", () => {
  it("is an empty overlay as shipped", () => {
    const file = readKeyFile(STARTER_KEYS);
    expect(file.maps.size).toBe(0);
    expect(file.localleader).toBeNull();
    expect(file.keyless).toBeNull();
    expect(() => buildEvilKeymap(file)).not.toThrow();
  });

  it("explains how to find and reload keys", () => {
    for (const cue of ["SPC h b", "SPC h f", "SPC h r", "SPC f e d", "nil", ":localleader"]) {
      expect(STARTER_KEYS).toContain(cue);
    }
  });

  it("has a few example groups", () => {
    expect(exampleGroups().length).toBeGreaterThanOrEqual(4);
  });

  it.each(exampleGroups().map((group) => [STARTER_KEYS.split("\n")[group[0]]?.trim(), group]))(
    "accepts the example %s once uncommented",
    (_first, group) => {
      const file = readKeyFile(uncomment(group));
      expect(file.maps.size + (file.localleader ? 1 : 0)).toBe(1);
      expect(() => buildEvilKeymap(file)).not.toThrow();
    },
  );

  it("accepts every example uncommented together", () => {
    const file = readKeyFile(uncomment(exampleGroups().flat()));
    expect(() => buildEvilKeymap(file)).not.toThrow();
    expect(file.maps.get("normal")?.length).toBe(4);
  });
});
