import { describe, expect, it } from "vitest";
import { EVIL_BUILD_DEFAULT, resolveEvilEnabled } from "./settings";

describe("resolveEvilEnabled", () => {
  it("uses the build default until the user chooses", () => {
    expect(resolveEvilEnabled({ stored: null, buildDefault: false })).toBe(false);
    expect(resolveEvilEnabled({ stored: null, buildDefault: true })).toBe(true);
  });

  it("lets an explicit choice win over either build default", () => {
    expect(resolveEvilEnabled({ stored: true, buildDefault: false })).toBe(true);
    expect(resolveEvilEnabled({ stored: true, buildDefault: true })).toBe(true);
    expect(resolveEvilEnabled({ stored: false, buildDefault: false })).toBe(false);
    expect(resolveEvilEnabled({ stored: false, buildDefault: true })).toBe(false);
  });

  it("is off by default in a build without EXPO_PUBLIC_YPASEO_MODAL_KEYS=on", () => {
    expect(EVIL_BUILD_DEFAULT).toBe(process.env.EXPO_PUBLIC_YPASEO_MODAL_KEYS === "on");
  });
});
