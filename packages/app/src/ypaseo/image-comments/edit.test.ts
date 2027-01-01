import { describe, expect, it } from "vitest";
import {
  countOf,
  openComment,
  pressImage,
  removeComment,
  startEdit,
  textOf,
  WHOLE,
  writeText,
  writtenIn,
} from "./edit";

const press = (x: number, y: number) => ({ x, y, width: 1000, height: 500 });

describe("writing comments on an image", () => {
  it("puts a mark where the image is pressed, and opens it", () => {
    const edit = pressImage(startEdit(undefined), press(0.25, 0.5));
    expect(edit.marks).toEqual([{ id: "mark-0", x: 0.25, y: 0.5, text: "" }]);
    expect(edit.open).toBe("mark-0");
  });

  it("opens the mark under the finger instead of putting a second one there", () => {
    let edit = writeText(pressImage(startEdit(undefined), press(0.25, 0.5)), "mark-0", "a");
    edit = writeText(pressImage(edit, press(0.28, 0.5)), "mark-1", "b");
    expect(edit.marks.map((mark) => mark.id)).toEqual(["mark-0", "mark-1"]);
    // 13 points from the first mark, 17 from the second.
    edit = pressImage(edit, press(0.263, 0.5));
    expect(edit.marks).toHaveLength(2);
    expect(edit.open).toBe("mark-0");
  });

  it("drops a mark that says nothing once another place is pressed or left", () => {
    const empty = pressImage(startEdit(undefined), press(0.1, 0.1));
    expect(pressImage(empty, press(0.9, 0.9)).marks.map((mark) => mark.id)).toEqual(["mark-1"]);
    expect(openComment(empty, WHOLE).marks).toEqual([]);
    expect(openComment(empty, null)).toMatchObject({ marks: [], open: null });
  });

  it("keeps a mark inside the image", () => {
    expect(pressImage(startEdit(undefined), press(1.2, -0.1)).marks[0]).toMatchObject({
      x: 1,
      y: 0,
    });
  });

  it("gives the message only what was written", () => {
    let edit = pressImage(startEdit(undefined), press(0.1, 0.2));
    expect(writtenIn(edit)).toBeNull();
    edit = writeText(edit, "mark-0", "  too dark ");
    edit = writeText(edit, WHOLE, "nice");
    expect(writtenIn(edit, "a.png")).toEqual({
      whole: "nice",
      marks: [{ x: 0.1, y: 0.2, text: "too dark" }],
      source: "a.png",
    });
    expect(countOf(writtenIn(edit))).toBe(2);
  });

  it("continues what is in the message, and removes one comment at a time", () => {
    let edit = startEdit({ whole: "all", marks: [{ x: 0.5, y: 0.5, text: "here" }] });
    expect(textOf(edit, "mark-0")).toBe("here");
    expect(pressImage(edit, press(0.1, 0.1)).open).toBe("mark-1");
    edit = removeComment(edit, WHOLE);
    expect(writtenIn(edit)).toEqual({ marks: [{ x: 0.5, y: 0.5, text: "here" }] });
    expect(writtenIn(removeComment(edit, "mark-0"))).toBeNull();
  });
});
