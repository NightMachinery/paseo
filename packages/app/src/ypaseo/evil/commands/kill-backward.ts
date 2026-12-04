// YPaseo fork: see YPASEO.md. M-DEL (Alt/Option+Backspace) in a text box, as Doom's
// kill-whitespace-or-word-backward: after blanks it deletes only the blanks, after a line break
// only the line break, otherwise the run of word characters (letters, digits, marks) or of
// punctuation the text ends in. It never crosses the start of the line. From the evilify skill's
// templates/kill-backward.js.

const BLANK = /[ \t]/;
const WORD = /[\p{L}\p{N}\p{M}]/u;

type Kind = "newline" | "blank" | "word" | "punct";

function kind(ch: string): Kind {
  if (ch === "\n") {
    return "newline";
  }
  if (BLANK.test(ch)) {
    return "blank";
  }
  return WORD.test(ch) ? "word" : "punct";
}

/** Where M-DEL's deletion starts for a cursor at `pos` in `text`. */
export function killBackwardStart(text: string, pos: number): number {
  if (pos <= 0) {
    return 0;
  }
  const k = kind(text[pos - 1]);
  if (k === "newline") {
    return pos - 1;
  }
  let i = pos - 1;
  while (i > 0 && kind(text[i - 1]) === k) {
    i--;
  }
  return i;
}
