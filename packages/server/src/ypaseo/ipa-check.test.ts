import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createIpaCheck } from "./ipa-check.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

let directory: string;
let warnings: string[];
let check: ReturnType<typeof createIpaCheck>;

beforeEach(async () => {
  directory = await createTempDir("ipa-checks-", { cleanup: "manual" });
  warnings = [];
  create();
});
afterEach(async () => {
  check.close();
  await removeTempDir(directory);
});

function create(options: { timeout?: number; idle?: number; pause?: number } = {}) {
  check = createIpaCheck({ directory, warn: (_, problem) => warnings.push(problem), ...options });
}

/** Registers a program that notes each start and answers every line with `answer(question)`. */
async function register(answer: string, name = "check.json", languages = ["de"]) {
  const starts = join(directory, "starts");
  const script = `
    require("fs").appendFileSync(${JSON.stringify(starts)}, "x");
    const answer = ${answer};
    require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
      const said = answer(JSON.parse(line));
      if (said !== undefined) console.log(typeof said === "string" ? said : JSON.stringify(said));
    });`;
  const command = [process.execPath, "-e", script];
  await writeFile(join(directory, name), JSON.stringify({ languages, command }));
}
const starts = async () => (await readFile(join(directory, "starts"), "utf8")).length;

const LOUD = "({ ipa }) => ({ ipa: ipa.map((sound) => sound.toUpperCase()) })";
const ask = async (word: string, language = "de") =>
  (await check.check({ language, words: [word], ipa: [word] }))?.ipa ?? null;

it("knows nothing without a file, or about another language", async () => {
  expect(await ask("a")).toBeNull();
  await register(LOUD);
  expect(await ask("a", "fr")).toBeNull();
  expect(await ask("a", "den")).toBeNull();
  expect(await check.check({ language: "de", words: [], ipa: [] })).toEqual({ ipa: [] });
  await expect(starts()).rejects.toThrow("ENOENT");
  expect(await ask("a", "de-AT")).toEqual(["A"]);
  expect(warnings).toEqual([]);
});

it("asks one running program, and gives every question its own answer", async () => {
  await register(LOUD);
  const words = ["a", "b", "c", "d"];
  expect(await Promise.all(words.map((word) => ask(word)))).toEqual([["A"], ["B"], ["C"], ["D"]]);
  await ask("e");
  expect(await starts()).toBe(1);
});

it("starts it again after it was idle", async () => {
  create({ idle: 30 });
  await register(LOUD);
  await ask("a");
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(await ask("b")).toEqual(["B"]);
  expect(await starts()).toBe(2);
  expect(warnings).toEqual([]);
});

it("refuses an answer of another length or shape, and goes on with the next", async () => {
  await register(`({ words: [word] }) =>
    word === "long" ? { ipa: ["1", "2"] } : word === "odd" ? "hello" : { ipa: ["ok"] }`);
  const answers = await Promise.allSettled([ask("long"), ask("odd"), ask("fine")]);
  expect(answers.map(({ status }) => status)).toEqual(["rejected", "rejected", "fulfilled"]);
  expect(warnings).toContain("The program answered 1 words with 2");
});

it("passes on the parts of the words, and does without them", async () => {
  await register(`({ words, pieces }) => ({
    ipa: words,
    pieces: words[0] === "old" ? undefined : words[0] === "odd" ? [["a"], []] : pieces,
  })`);
  const parts = (word: string) =>
    check.check({ language: "de", words: [word, "b"], ipa: ["", ""], pieces: [["x", "y"], []] });
  expect(await parts("Haustür")).toEqual({ ipa: ["Haustür", "b"], pieces: [["x", "y"], []] });
  expect(await parts("old")).toEqual({ ipa: ["old", "b"] });
  await expect(parts("odd")).rejects.toThrow("other parts than it was asked about");
  await expect(
    check.check({ language: "de", words: ["a"], ipa: [""], pieces: [] }),
  ).rejects.toThrow("one list of parts per word");
});

it("stops a program that does not answer, and lets it rest", async () => {
  create({ timeout: 400, pause: 60_000 });
  await register("() => undefined");
  const answers = await Promise.allSettled([ask("a"), ask("b")]);
  expect(answers.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
  await expect(ask("c")).rejects.toThrow("no answer for 0.4 seconds");
  expect(await starts()).toBe(1);
  expect(warnings).toEqual(["The program gave no answer for 0.4 seconds"]);
});

it("reports why a program ended, or could not start", async () => {
  create({ pause: 0 });
  await register(`() => { console.error("no dictionary"); process.exit(3); }`);
  await expect(ask("a")).rejects.toThrow("no dictionary");
  await writeFile(
    join(directory, "check.json"),
    JSON.stringify({ languages: ["de"], command: ["/does/not/exist"] }),
  );
  await expect(ask("a")).rejects.toThrow("ENOENT");
  await writeFile(join(directory, "check.json"), JSON.stringify({ languages: ["de"] }));
  expect(await ask("a")).toBeNull();
  expect(warnings).toHaveLength(3);
});
