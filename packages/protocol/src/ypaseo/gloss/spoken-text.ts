// YPaseo fork: see YPASEO.md. What is read aloud of a piece of text.
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
const QUOTES = "\"'`„“”‚‘’«»‹›「」『』";
const SURROUNDING_QUOTES = new RegExp(`^[\\s${QUOTES}]+|[\\s${QUOTES}]+$`, "g");

export function isLanguageTag(value: string): boolean {
  return LANGUAGE_PATTERN.test(value);
}

/** What is read aloud of a label: its text without surrounding quotes. */
export function spokenText(label: string): string {
  return label.replace(/\s+/g, " ").replace(SURROUNDING_QUOTES, "");
}

/** A single word, without the punctuation the sentence put around it. */
export function spokenWord(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}
