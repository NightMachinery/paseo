// YPaseo fork: see YPASEO.md (defaults file).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readDefaults, resolveConfigFilePath } from "./ypaseo-defaults.js";

describe("the defaults file", () => {
  let folder: string;
  let file: string;
  const warn = vi.fn();
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "ypaseo-defaults-"));
    file = path.join(folder, "defaults.json");
    warn.mockReset();
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("gives what it sets, and leaves out what it does not know", () => {
    writeFileSync(file, '{"modalKeys": false, "setupDone": true, "later": 1}');
    expect(readDefaults(file, warn)).toEqual({ modalKeys: false, setupDone: true });
    expect(warn).not.toHaveBeenCalled();
  });

  it("changes nothing when it is missing, and says so when it is broken", () => {
    expect(readDefaults(file, warn)).toEqual({});
    expect(warn).not.toHaveBeenCalled();
    for (const text of ["{", '{"modalKeys": "no"}', "[]"]) {
      writeFileSync(file, text);
      expect(readDefaults(file, warn), text).toEqual({});
    }
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("lies beside keys.edn", () => {
    expect(resolveConfigFilePath("defaults.json", {}, "/Users/me")).toBe(
      "/Users/me/.config/ypaseo/defaults.json",
    );
    expect(resolveConfigFilePath("defaults.json", { XDG_CONFIG_HOME: "/cfg" }, "/Users/me")).toBe(
      "/cfg/ypaseo/defaults.json",
    );
  });
});
