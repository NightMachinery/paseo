// YPaseo fork: see YPASEO.md. A non-evaluating EDN reader for evil's keymap files, hand-written so
// the fork adds no dependency. It reads every EDN form (so `#_` can discard any of them) and keeps
// the line each form starts on, which the keymap error banner names. Deciding which forms a keymap
// may hold is keyfile.ts's job: numbers, symbols, lists, sets and tagged literals are read here
// and rejected there.

export class EdnSyntaxError extends Error {
  readonly reason: string;
  readonly line: number;
  constructor(reason: string, line: number) {
    super(`line ${line}: ${reason}`);
    this.name = "EdnSyntaxError";
    this.reason = reason;
    this.line = line;
  }
}

export interface EdnMapEntry {
  key: EdnForm;
  value: EdnForm;
}

export type EdnForm =
  | { kind: "map"; line: number; entries: EdnMapEntry[] }
  | { kind: "vector"; line: number; items: EdnForm[] }
  | { kind: "list"; line: number; items: EdnForm[] }
  | { kind: "set"; line: number; items: EdnForm[] }
  | { kind: "keyword"; line: number; name: string }
  | { kind: "string"; line: number; value: string }
  | { kind: "nil"; line: number }
  | { kind: "boolean"; line: number; value: boolean }
  | { kind: "number"; line: number; text: string }
  | { kind: "character"; line: number; text: string }
  | { kind: "symbol"; line: number; name: string }
  | { kind: "tagged"; line: number; tag: string; form: EdnForm };

const DELIMITERS = new Set(["(", ")", "[", "]", "{", "}", '"', ";", ","]);
const CLOSERS: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",";
}

interface Cursor {
  text: string;
  at: number;
  line: number;
}

function peek(cursor: Cursor): string {
  return cursor.text[cursor.at] ?? "";
}

function advance(cursor: Cursor): string {
  const ch = cursor.text[cursor.at] ?? "";
  cursor.at += 1;
  if (ch === "\n") {
    cursor.line += 1;
  }
  return ch;
}

function skipBlank(cursor: Cursor): void {
  while (cursor.at < cursor.text.length) {
    const ch = peek(cursor);
    if (isWhitespace(ch)) {
      advance(cursor);
    } else if (ch === ";") {
      while (cursor.at < cursor.text.length && peek(cursor) !== "\n") {
        advance(cursor);
      }
    } else {
      return;
    }
  }
}

const STRING_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  "\\": "\\",
  n: "\n",
  t: "\t",
  r: "\r",
  b: "\b",
  f: "\f",
};

function readString(cursor: Cursor): EdnForm {
  const line = cursor.line;
  advance(cursor);
  let value = "";
  for (;;) {
    if (cursor.at >= cursor.text.length) {
      throw new EdnSyntaxError("a string without its closing quote", line);
    }
    const ch = advance(cursor);
    if (ch === '"') {
      return { kind: "string", line, value };
    }
    if (ch !== "\\") {
      value += ch;
      continue;
    }
    const escape = advance(cursor);
    if (escape === "u") {
      const hex = cursor.text.slice(cursor.at, cursor.at + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
        throw new EdnSyntaxError(`a bad \\u escape in a string`, cursor.line);
      }
      cursor.at += 4;
      value += String.fromCharCode(parseInt(hex, 16));
      continue;
    }
    const replacement = STRING_ESCAPES[escape];
    if (replacement === undefined) {
      throw new EdnSyntaxError(`an unknown escape \\${escape} in a string`, cursor.line);
    }
    value += replacement;
  }
}

function readToken(cursor: Cursor): string {
  let token = "";
  while (cursor.at < cursor.text.length) {
    const ch = peek(cursor);
    if (isWhitespace(ch) || DELIMITERS.has(ch)) {
      break;
    }
    token += advance(cursor);
  }
  return token;
}

const NUMBER = /^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?[MN]?$|^[+-]?\d+\/\d+$/;

function classifyToken(token: string, line: number): EdnForm {
  if (token === "nil") {
    return { kind: "nil", line };
  }
  if (token === "true" || token === "false") {
    return { kind: "boolean", line, value: token === "true" };
  }
  if (token.startsWith(":")) {
    const name = token.slice(1);
    if (name === "" || name.startsWith(":")) {
      throw new EdnSyntaxError(`"${token}" is not a keyword`, line);
    }
    return { kind: "keyword", line, name };
  }
  if (NUMBER.test(token)) {
    return { kind: "number", line, text: token };
  }
  return { kind: "symbol", line, name: token };
}

function readSequence(cursor: Cursor, open: string): EdnForm[] {
  const line = cursor.line;
  const close = CLOSERS[open];
  const items: EdnForm[] = [];
  for (;;) {
    skipBlank(cursor);
    if (cursor.at >= cursor.text.length) {
      throw new EdnSyntaxError(`"${open}" without its closing "${close}"`, line);
    }
    if (peek(cursor) === close) {
      advance(cursor);
      return items;
    }
    const form = readForm(cursor);
    if (form) {
      items.push(form);
    }
  }
}

function readMap(cursor: Cursor, line: number): EdnForm {
  const items = readSequence(cursor, "{");
  if (items.length % 2 !== 0) {
    throw new EdnSyntaxError("a map needs a value for every key", line);
  }
  const entries: EdnMapEntry[] = [];
  for (let i = 0; i < items.length; i += 2) {
    entries.push({ key: items[i], value: items[i + 1] });
  }
  return { kind: "map", line, entries };
}

function readDispatch(cursor: Cursor, line: number): EdnForm | null {
  advance(cursor);
  const next = peek(cursor);
  if (next === "_") {
    advance(cursor);
    skipBlank(cursor);
    if (cursor.at >= cursor.text.length) {
      throw new EdnSyntaxError("#_ with nothing after it", line);
    }
    readForm(cursor);
    return null;
  }
  if (next === "{") {
    advance(cursor);
    return { kind: "set", line, items: readSequence(cursor, "{") };
  }
  const tag = readToken(cursor);
  if (tag === "") {
    throw new EdnSyntaxError(`"#${next}" is not EDN`, line);
  }
  skipBlank(cursor);
  const form = readForm(cursor);
  if (!form) {
    throw new EdnSyntaxError(`the tag #${tag} has nothing to tag`, line);
  }
  return { kind: "tagged", line, tag, form };
}

/** Reads one form at the cursor; null for a form `#_` discarded. */
function readForm(cursor: Cursor): EdnForm | null {
  skipBlank(cursor);
  const line = cursor.line;
  const ch = peek(cursor);
  if (ch === '"') {
    return readString(cursor);
  }
  if (ch === "{") {
    advance(cursor);
    return readMap(cursor, line);
  }
  if (ch === "[") {
    advance(cursor);
    return { kind: "vector", line, items: readSequence(cursor, "[") };
  }
  if (ch === "(") {
    advance(cursor);
    return { kind: "list", line, items: readSequence(cursor, "(") };
  }
  if (ch === ")" || ch === "]" || ch === "}") {
    throw new EdnSyntaxError(`a closing "${ch}" without its opening bracket`, line);
  }
  if (ch === "#") {
    return readDispatch(cursor, line);
  }
  if (ch === "\\") {
    advance(cursor);
    return { kind: "character", line, text: `\\${advance(cursor)}${readToken(cursor)}` };
  }
  return classifyToken(readToken(cursor), line);
}

/** Every top-level form in text, in order, without the ones `#_` discarded. */
export function readEdnForms(text: string): EdnForm[] {
  const cursor: Cursor = { text, at: 0, line: 1 };
  const forms: EdnForm[] = [];
  for (skipBlank(cursor); cursor.at < text.length; skipBlank(cursor)) {
    const form = readForm(cursor);
    if (form) {
      forms.push(form);
    }
  }
  return forms;
}

/** How a form reads in an error message. */
export function describeEdnForm(form: EdnForm): string {
  switch (form.kind) {
    case "keyword":
      return `:${form.name}`;
    case "string":
      return JSON.stringify(form.value);
    case "nil":
      return "nil";
    case "boolean":
      return String(form.value);
    case "number":
    case "character":
      return form.text;
    case "symbol":
      return form.name;
    case "tagged":
      return `#${form.tag} ${describeEdnForm(form.form)}`;
    case "map":
      return "a map";
    case "vector":
      return "a vector";
    case "list":
      return "a list";
    case "set":
      return "a set";
  }
}
