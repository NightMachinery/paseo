// YPaseo fork: see YPASEO.md. A program on this machine may correct the pronunciations on a word
// card and fill in missing ones. It is registered by a file in $PASEO_HOME/ipa-checks and answers one line of JSON with one
// line of JSON until its input ends (docs/ypaseo-speech.md). What it knows is its own business.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { SessionInboundMessage, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { CheckIpaRequest } from "@getpaseo/protocol/ypaseo/speech";
import { resolvePaseoHome } from "../server/paseo-home.js";
import {
  commandSchema,
  createRegistrationFolder,
  explain,
  type Command,
} from "./registration-folder.js";

/** For each answer, the first of which waits for the program to start. */
const TIMEOUT_MS = 5000;
/** An unused program ends after this. */
const IDLE_MS = 5 * 60_000;
/** A program that failed is not started again for every card of a chat. */
const PAUSE_MS = 30_000;
const MAX_LENGTH = 20_000;

const fileSchema = z.object({
  languages: z.array(z.string().trim().toLowerCase().min(1)).min(1),
  command: commandSchema,
});
const answerSchema = z.object({
  ipa: z.array(z.string()),
  pieces: z.array(z.array(z.string())).optional(),
});
type Answer = z.infer<typeof answerSchema>;

interface Question {
  asked: CheckIpaRequest;
  resolve: (answer: Answer) => void;
  reject: (error: Error) => void;
}

interface Program {
  ask: (question: CheckIpaRequest) => Promise<Answer>;
  end: () => void;
}

function readAnswer(line: string, { words, pieces: cut }: CheckIpaRequest): Answer {
  const { ipa, pieces } = answerSchema.parse(JSON.parse(line));
  if (ipa.length !== words.length) {
    throw new Error(`The program answered ${words.length} words with ${ipa.length}`);
  }
  // A program that does not know them leaves them out.
  if (!cut || !pieces) return { ipa };
  const fits = ({ length }: string[], index: number) =>
    length === 0 || length === cut[index]!.length;
  if (pieces.length !== words.length || !pieces.every(fits)) {
    throw new Error("The program answered with other parts than it was asked about");
  }
  return { ipa, pieces };
}

/** Keeps the program running while it is asked. `onEnd` hears why it stopped, or null for idleness. */
function startProgram(
  [file, ...args]: Command,
  { timeout, idle }: { timeout: number; idle: number },
  onEnd: (failure: Error | null) => void,
): Program {
  const child = spawn(file, args, { cwd: homedir(), stdio: "pipe" });
  const waiting: Question[] = [];
  let timer: NodeJS.Timeout | undefined;
  let lastWords = "";
  let ended = false;

  function end(failure: Error | null): void {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    onEnd(failure);
    for (const { reject } of waiting.splice(0)) reject(failure ?? new Error("The program ended"));
    child.stdin.end();
    // It should end with its input.
    const kill = setTimeout(() => child.kill("SIGKILL"), failure ? 0 : timeout).unref();
    child.once("close", () => clearTimeout(kill));
  }

  function watch(): void {
    clearTimeout(timer);
    timer =
      waiting.length > 0
        ? setTimeout(
            () => end(new Error(`The program gave no answer for ${timeout / 1000} seconds`)),
            timeout,
          )
        : setTimeout(() => end(null), idle);
    // The host need not stay up for it.
    timer.unref();
  }

  child.on("error", end);
  child.on("close", (code) =>
    end(new Error(lastWords || `The program ended by itself with code ${code}`)),
  );
  // Its end is the error worth reporting.
  child.stdin.on("error", () => {});
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    lastWords = text.trim().split("\n").at(-1)?.trim() || lastWords;
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    const question = waiting.shift();
    if (!question) return end(new Error("The program printed more lines than it was asked"));
    try {
      question.resolve(readAnswer(line, question.asked));
    } catch (failure) {
      question.reject(new Error(explain(failure)));
    }
    watch();
  });
  watch();

  return {
    ask: (asked) =>
      new Promise((resolve, reject) => {
        const { language, words, ipa, pieces } = asked;
        waiting.push({ asked, resolve, reject });
        child.stdin.write(`${JSON.stringify({ language, words, ipa, pieces })}\n`);
        if (waiting.length === 1) watch();
      }),
    end: () => end(null),
  };
}

export function createIpaCheck({
  directory,
  warn,
  timeout = TIMEOUT_MS,
  idle = IDLE_MS,
  pause = PAUSE_MS,
}: {
  directory: string;
  /** Told once about each problem of a file, not on every request. */
  warn: (path: string, problem: string) => void;
  timeout?: number;
  idle?: number;
  pause?: number;
}) {
  const folder = createRegistrationFolder({ directory, schema: fileSchema, warn });
  const programs = new Map<string, Program>();
  const failed = new Map<string, { failure: Error; until: number }>();

  function programFor(command: Command): Program {
    const key = JSON.stringify(command);
    const running = programs.get(key);
    if (running) return running;
    const last = failed.get(key);
    if (last && Date.now() < last.until) throw last.failure;
    const program = startProgram(command, { timeout, idle }, (failure) => {
      programs.delete(key);
      if (failure) failed.set(key, { failure, until: Date.now() + pause });
    });
    programs.set(key, program);
    return program;
  }

  return {
    /**
     * The pronunciations as they should be; null when no program knows the language. Without words
     * that is all it says, and no program runs.
     */
    async check(question: CheckIpaRequest): Promise<Answer | null> {
      const { language, words, ipa, pieces = [] } = question;
      if (words.length !== ipa.length) throw new Error("There must be one pronunciation per word");
      if (question.pieces && pieces.length !== words.length) {
        throw new Error("There must be one list of parts per word");
      }
      if (JSON.stringify([words, ipa, pieces]).length > MAX_LENGTH)
        throw new Error("The text is too long");
      const tag = language.toLowerCase();
      const registration = (await folder.list()).find(({ file }) =>
        file.languages.some((known) => tag === known || tag.startsWith(`${known}-`)),
      );
      if (!registration) return null;
      if (words.length === 0) return { ipa: [] };
      try {
        return await programFor(registration.file.command).ask(question);
      } catch (failure) {
        folder.report(registration.path, failure);
        throw failure;
      }
    },
    close: () => programs.forEach((program) => program.end()),
  };
}

let ipaCheck: ReturnType<typeof createIpaCheck> | null = null;

export async function checkIpaMessage(
  {
    requestId,
    language,
    words,
    ipa,
    pieces,
  }: Extract<SessionInboundMessage, { type: "speech.check_ipa.request" }>,
  logger: { warn: (details: object, message: string) => void },
): Promise<SessionOutboundMessage> {
  ipaCheck ??= createIpaCheck({
    directory: join(resolvePaseoHome(), "ipa-checks"),
    warn: (path, problem) => logger.warn({ path, problem }, "Pronunciation check has a problem"),
  });
  const answer = await ipaCheck.check({ language, words, ipa, pieces });
  return {
    type: "speech.check_ipa.response",
    payload: { requestId, ...(answer ?? { ipa: null }) },
  };
}
