export function split(text: string): string[] {
  const argv: string[] = [];
  let quote = "",
    arg = "",
    started = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (!quote && /\s/.test(char)) {
      if (started) argv.push(arg);
      arg = "";
      started = false;
      continue;
    }
    started = true;
    if (char === quote) quote = "";
    else if (!quote && (char === "'" || char === '"')) quote = char;
    else if (char === "\\" && quote !== "'") {
      if (i + 1 === text.length) throw new Error("Unfinished command escape");
      if (quote && !['"', "\\", "$", "`", "\n"].includes(text[i + 1])) arg += char;
      else if (text[++i] !== "\n") arg += text[i];
    } else arg += char;
  }
  if (quote) throw new Error("Unclosed command quote");
  if (started) argv.push(arg);
  return argv;
}

export function join(argv: readonly string[]): string {
  return argv
    .map((arg) => (arg && !/[\s'"\\]/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'"))
    .join(" ");
}
