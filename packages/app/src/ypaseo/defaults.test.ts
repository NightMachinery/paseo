// YPaseo fork: see YPASEO.md (defaults file).
import { describe, expect, it } from "vitest";
import { parseDefaults } from "./defaults";

describe("parseDefaults", () => {
  it("reads what the desktop app hands over", () => {
    const argument = encodeURIComponent('{"modalKeys":false,"setupDone":true}');
    expect(parseDefaults(argument)).toEqual({ modalKeys: false, setupDone: true });
  });

  it("sets nothing without a file, on the web and in an older desktop app", () => {
    for (const argument of [undefined, "", "%", encodeURIComponent('{"modalKeys":1}')]) {
      expect(parseDefaults(argument)).toEqual({});
    }
  });
});
