import { describe, expect, it } from "vitest";
import { EdnSyntaxError, readEdnForms } from "./edn";

describe("readEdnForms", () => {
  it("reads maps, vectors, keywords, strings, nil and line numbers", () => {
    const [form] = readEdnForms('{:normal\n {"g t" :tab-next, "x" nil}\n :keyless [:a]}');
    expect(form.kind).toBe("map");
    if (form.kind !== "map") return;
    const [normal, keyless] = form.entries;
    expect(normal.key).toMatchObject({ kind: "keyword", name: "normal", line: 1 });
    expect(normal.value.kind).toBe("map");
    if (normal.value.kind !== "map") return;
    expect(normal.value.entries[0].key).toMatchObject({ kind: "string", value: "g t", line: 2 });
    expect(normal.value.entries[1].value.kind).toBe("nil");
    expect(keyless.value).toMatchObject({ kind: "vector", line: 3 });
  });

  it("skips comments, commas and #_ discards", () => {
    const forms = readEdnForms('; a comment\n{"a" :x, #_ "b" #_ :y "c" :z} ; trailing');
    expect(forms).toHaveLength(1);
    const [form] = forms;
    if (form.kind !== "map") throw new Error("expected a map");
    expect(form.entries.map((entry) => entry.key)).toMatchObject([
      { kind: "string", value: "a" },
      { kind: "string", value: "c" },
    ]);
  });

  it("decodes string escapes", () => {
    const [form] = readEdnForms('"C-\\\\ C-n \\"q\\" \\u00e9\\n"');
    expect(form).toMatchObject({ kind: "string", value: 'C-\\ C-n "q" é\n' });
  });

  it("reports several top-level forms", () => {
    expect(readEdnForms("{} {}")).toHaveLength(2);
    expect(readEdnForms("")).toHaveLength(0);
  });

  it("rejects unterminated forms and strings with a line", () => {
    expect(() => readEdnForms('{"a" :x')).toThrow(EdnSyntaxError);
    expect(() => readEdnForms('\n"open')).toThrow(EdnSyntaxError);
    try {
      readEdnForms('{\n"a" :x\n');
    } catch (error) {
      expect(error).toBeInstanceOf(EdnSyntaxError);
      if (error instanceof EdnSyntaxError) expect(error.line).toBeGreaterThan(0);
    }
  });

  it("reads tagged literals as tagged forms so the keymap can reject them", () => {
    const [form] = readEdnForms('#inst "2020"');
    expect(form.kind).toBe("tagged");
  });
});
