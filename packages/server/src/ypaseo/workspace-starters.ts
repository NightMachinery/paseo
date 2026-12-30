// YPaseo fork: see YPASEO.md. Programs on this machine add rows to the New workspace project
// picker by putting a file in $PASEO_HOME/workspace-starters (docs/ypaseo-workspace-starters.md).
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve as absolute } from "node:path";
import { z } from "zod";
import { MAX_EXPLICIT_AGENT_TITLE_CHARS } from "@getpaseo/protocol/agent-title-limits";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import {
  starterAgentSchema,
  starterItemSchema,
  type WorkspaceStarter,
} from "@getpaseo/protocol/ypaseo/workspace-starters";
import { expandTilde } from "../utils/path.js";
import {
  commandSchema,
  createRegistrationFolder,
  explain,
  localPath,
  type Command,
  type Registration,
} from "./registration-folder.js";

const TIMEOUT_MS = 3000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

const title = z.string().trim().min(1);

const itemSchema = starterItemSchema.extend({
  title,
  cwd: localPath,
  usedAt: z
    .string()
    .refine((time) => !Number.isNaN(Date.parse(time)), "must be an ISO time")
    .optional(),
  agent: starterAgentSchema.default({}),
});
const itemsSchema = z.object({ items: z.array(itemSchema) });
const fileSchema = z
  .object({
    title,
    description: z.string().optional(),
    icon: z.string().optional(),
    agent: starterAgentSchema.default({}),
    items: z.array(itemSchema).optional(),
    command: commandSchema.optional(),
    workspaceTitleCommand: commandSchema.optional(),
  })
  .refine(
    ({ items, command }) => (items === undefined) !== (command === undefined),
    "needs either `items` or `command`",
  );

/** Runs a starter's command, without a shell, and returns what it printed. */
function run([file, ...args]: Command, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd: homedir(), timeout, killSignal: "SIGKILL", maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const said = stderr.trim().split("\n").at(-1)?.trim();
        if (said) return reject(new Error(said));
        if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          return reject(new Error("The command printed more than 1 MB"));
        }
        if (error.killed) {
          return reject(new Error(`The command took longer than ${timeout / 1000} seconds`));
        }
        if (typeof error.code === "number") {
          return reject(new Error(`The command ended with code ${error.code}`));
        }
        reject(error);
      },
    );
    // A command that reads its input must not wait for some.
    child.stdin?.on("error", () => {});
    child.stdin?.end();
  });
}

async function itemsFromCommand(command: Command, timeout: number) {
  const printed = await run(command, timeout);
  let value: unknown;
  try {
    value = JSON.parse(printed);
  } catch {
    throw new Error("The command did not print JSON");
  }
  return itemsSchema.parse(value).items;
}

/** What a program calls something, as one line that fits a title. Null when nothing is left. */
export function cleanTitle(text: string): string | null {
  const line = text
    .split(/[\r\n\u2028\u2029]/)
    // Control characters, and the marks that turn the direction of the text after them.
    .map((part) => part.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " "))
    .map((part) => part.replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!line) return null;
  const cut = line.slice(0, MAX_EXPLICIT_AGENT_TITLE_CHARS);
  // Not half of a character that takes two places.
  return cut.replace(/[\ud800-\udbff]$/, "").trim();
}

export type WorkspaceStarters = ReturnType<typeof createWorkspaceStarters>;

export function createWorkspaceStarters({
  directory,
  warn,
  timeout = TIMEOUT_MS,
}: {
  directory: string;
  /** Told once about each problem of a file, not on every request. */
  warn: (path: string, problem: string) => void;
  timeout?: number;
}) {
  const folder = createRegistrationFolder({ directory, schema: fileSchema, warn });
  let running: Promise<WorkspaceStarter[]> | null = null;
  let handedOut: WorkspaceStarter[] | null = null;

  async function read({
    id,
    path,
    file,
  }: Registration<z.infer<typeof fileSchema>>): Promise<WorkspaceStarter> {
    let items = file.items ?? [];
    let error: string | null = null;
    if (file.command) {
      try {
        items = await itemsFromCommand(file.command, timeout);
      } catch (failure) {
        error = explain(failure);
        folder.report(path, failure);
      }
    }
    if (!error) folder.solved(path);
    return {
      id,
      title: file.title,
      description: file.description,
      icon: file.icon,
      items: items.map(({ agent, ...item }) =>
        Object.assign(item, { agent: { ...file.agent, ...agent } }),
      ),
      error,
    };
  }

  const readAll = async () => (handedOut = await Promise.all((await folder.list()).map(read)));

  /** Clients that ask at the same time share one run of the commands. */
  function list(): Promise<WorkspaceStarter[]> {
    running ??= readAll().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    list,

    /** The item a new chat was started from. An app sends its folder and first message unchanged. */
    async findItem(chat: { cwd: string; prompt: string }) {
      const cwd = absolute(expandTilde(chat.cwd));
      const prompt = chat.prompt.trim();
      if (!prompt) return null;
      for (const { id, items } of handedOut ?? (await list())) {
        const item = items.find(
          (one) => one.prompt?.trim() === prompt && absolute(one.cwd) === cwd,
        );
        const name = item && cleanTitle(item.title);
        if (name) return { starter: id, title: name };
      }
      return null;
    },

    /** What the starter's program calls this chat now. Null when it has no name for it. */
    async askTitle(starter: string, agentId: string): Promise<string | null> {
      const found = (await folder.list()).find(({ id }) => id === starter);
      const command = found?.file.workspaceTitleCommand;
      if (!command) return null;
      const place = `${found.path} (workspaceTitleCommand)`;
      try {
        const printed = await run([...command, agentId], timeout);
        folder.solved(place);
        return cleanTitle(printed);
      } catch (failure) {
        folder.report(place, failure);
        return null;
      }
    },
  };
}

interface Log {
  warn: (details: object, message: string) => void;
}

/** One for each home folder, since tests run several hosts in one process. */
const ofHome = new Map<string, WorkspaceStarters>();

export function startersOf(paseoHome: string, logger: Log): WorkspaceStarters {
  let starters = ofHome.get(paseoHome);
  if (!starters) {
    starters = createWorkspaceStarters({
      directory: join(paseoHome, "workspace-starters"),
      warn: (path, problem) => logger.warn({ path, problem }, "Workspace starter has a problem"),
    });
    ofHome.set(paseoHome, starters);
  }
  return starters;
}

export async function listStartersRequest(
  msg: { requestId: string },
  paseoHome: string,
  logger: Log,
): Promise<SessionOutboundMessage> {
  return {
    type: "workspace.starters.list.response",
    payload: { requestId: msg.requestId, starters: await startersOf(paseoHome, logger).list() },
  };
}
