import { expect, it } from "vitest";
import { withoutPadding } from "./m4a.js";

function box(type: string, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

const numbers = (...values: number[]) => {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeUInt32BE(value, index * 4));
  return buffer;
};

/** A file whose sound is two chunks, "one" and "two", listed by where they start. */
function sound(padding: number, shift = 0) {
  const at = (first: number) =>
    box(
      "moov",
      box("mvhd"),
      box(
        "trak",
        box("mdia", box("minf", box("stbl", box("stco", numbers(0, 2, first, first + 3))))),
      ),
    );
  const ftyp = box("ftyp", Buffer.from("M4A "));
  const free = padding ? [box("free", Buffer.alloc(padding))] : [];
  const first = ftyp.length + at(0).length + (free[0]?.length ?? 0) + 8 + shift;
  return Buffer.concat([ftyp, at(first), ...free, box("mdat", Buffer.from("onetwo"))]);
}

it("takes the padding out and moves the chunk offsets with it", () => {
  expect(withoutPadding(sound(500))).toEqual(sound(0));
});

it("leaves any other file alone", () => {
  for (const file of [sound(0), Buffer.from("not a sound"), Buffer.alloc(0), sound(500, -400)]) {
    expect(withoutPadding(file)).toBe(file);
  }
});
