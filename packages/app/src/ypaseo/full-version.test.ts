import { describe, expect, it } from "vitest";
import { fullVersion } from "./full-version";

describe("fullVersion", () => {
  it("adds the Y version to the upstream version", () => {
    expect(fullVersion("0.19.2", 23)).toBe("0.19.2 · Y 23");
  });

  it("leaves the version of an upstream host as it is", () => {
    expect(fullVersion("0.19.2", undefined)).toBe("0.19.2");
    expect(fullVersion(null, undefined)).toBeNull();
  });
});
