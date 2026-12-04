import { describe, expect, it } from "vitest";
import { KeymapError, readKeyFile } from "./keyfile";

function problem(text: string): KeymapError {
  try {
    readKeyFile(text);
  } catch (error) {
    if (error instanceof KeymapError) return error;
    throw error;
  }
  throw new Error("expected a KeymapError");
}

describe("readKeyFile", () => {
  it("reads named maps, labels, removals, the localleader and keyless commands", () => {
    const file = readKeyFile(`
      ; my keys
      {:localleader ["," "SPC m"]
       :normal {"g t" :tab-next "SPC b" "buffers" "Ctrl+x" nil}
       :keyless [:cheatsheet]}`);
    expect(file.localleader?.items).toEqual([",", "SPC m"]);
    expect(file.keyless?.items).toEqual(["cheatsheet"]);
    expect(file.maps.get("normal")).toMatchObject([
      { chord: "g t", value: { kind: "command", command: "tab-next" }, line: 4 },
      { chord: "SPC b", value: { kind: "label", label: "buffers" } },
      { chord: "C-x", raw: "Ctrl+x", value: { kind: "remove" } },
    ]);
  });

  it("accepts {} as no changes", () => {
    expect(readKeyFile("{}").maps.size).toBe(0);
  });

  it("rejects an empty file and a second top-level form", () => {
    expect(problem("  ; nothing\n").reason).toMatch(/empty/);
    expect(problem("{}\n{}")).toMatchObject({ line: 2 });
    expect(problem("[]").reason).toMatch(/one map/);
  });

  it("rejects tagged literals and unsupported value types", () => {
    expect(problem('{:normal {"x" #inst "2020"}}').map).toBe("normal");
    expect(problem('{:normal {"x" 42}}').reason).toMatch(/command keyword, nil, or a label/);
    expect(problem('{:normal {"x" ""}}').reason).toMatch(/empty label/);
    expect(problem('{:normal {"x" :ns/cmd}}').reason).toMatch(/namespace/);
  });

  it("rejects unknown maps and a map named twice", () => {
    expect(problem("{:nomral {}}")).toMatchObject({ map: "nomral" });
    expect(problem("{:nomral {}}").reason).toMatch(/unknown map/);
    expect(problem("{:normal {}\n :normal {}}")).toMatchObject({ map: "normal", line: 2 });
  });

  it("rejects malformed chords with the map, chord and line", () => {
    const error = problem('{:normal\n {"S-/" :x}}');
    expect(error).toMatchObject({ map: "normal", chord: "S-/", line: 2 });
    expect(error.message).toMatch(/^line 2 \(:normal "S-\/"\): /);
  });

  it("rejects raw and normalized duplicates", () => {
    expect(problem('{:normal {"C-x" :a\n "C-x" :b}}')).toMatchObject({ line: 2 });
    expect(problem('{:normal {"C-x" :a\n "Ctrl+x" :b}}').reason).toMatch(/same chord as "C-x"/);
  });

  it("rejects a non-vector localleader and keyless", () => {
    expect(problem('{:localleader ","}').map).toBe("localleader");
    expect(problem('{:keyless ["x"]}').map).toBe("keyless");
  });

  it("rejects a file over 64 KiB", () => {
    expect(problem(`{${" ".repeat(70 * 1024)}}`).reason).toMatch(/KiB/);
  });
});
