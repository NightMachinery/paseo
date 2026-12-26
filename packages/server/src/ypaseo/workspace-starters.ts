// YPaseo fork: see YPASEO.md. Programs on this machine add rows to the New workspace project
// picker by putting a file in $PASEO_HOME/workspace-starters (docs/ypaseo-workspace-starters.md).
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import {
  starterAgentSchema,
  starterItemSchema,
  type WorkspaceStarter,
} from "@getpaseo/protocol/ypaseo/workspace-starters";
import { resolvePaseoHome } from "../server/paseo-home.js";

const TIMEOUT_MS = 3000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

const localPath = z
  .string()
  .transform((path) => (path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path))
  .refine(isAbsolute, "must be absolute or start with ~/");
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
    command: z.tuple([localPath], z.string()).optional(),
  })
  .refine(
    ({ items, command }) => (items === undefined) !== (command === undefined),
    "needs either `items` or `command`",
  );

function explain(error: unknown): string {
  if (error instanceof z.ZodError) return z.prettifyError(error).replace(/\s*\n\s*/g, " ");
  return error instanceof Error ? error.message : String(error);
}

/** Runs a starter's command, without a shell, and returns what it printed. */
function run([file, ...args]: readonly [string, ...string[]], timeout: number): Promise<string> {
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

async function itemsFromCommand(command: readonly [string, ...string[]], timeout: number) {
  const printed = await run(command, timeout);
  let value: unknown;
  try {
    value = JSON.parse(printed);
  } catch {
    throw new Error("The command did not print JSON");
  }
  return itemsSchema.parse(value).items;
}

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
  const reported = new Map<string, string>();
  let running: Promise<WorkspaceStarter[]> | null = null;

  function report(path: string, problem: string) {
    if (reported.get(path) === problem) return;
    reported.set(path, problem);
    warn(path, problem);
  }

  async function read(name: string): Promise<WorkspaceStarter[]> {
    const path = join(directory, name);
    try {
      const file = fileSchema.parse(JSON.parse(await readFile(path, "utf8")));
      let items = file.items ?? [];
      let error: string | null = null;
      if (file.command) {
        try {
          items = await itemsFromCommand(file.command, timeout);
        } catch (failure) {
          error = explain(failure);
          report(path, error);
        }
      }
      if (!error) reported.delete(path);
      return [
        {
          id: name.slice(0, -".json".length),
          title: file.title,
          description: file.description,
          icon: file.icon,
          items: items.map(({ agent, ...item }) =>
            Object.assign(item, { agent: { ...file.agent, ...agent } }),
          ),
          error,
        },
      ];
    } catch (failure) {
      report(path, explain(failure));
      return [];
    }
  }

  async function list(): Promise<WorkspaceStarter[]> {
    const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") report(directory, explain(error));
      return [];
    });
    const files = names.filter((name) => name.endsWith(".json") && !name.startsWith("."));
    return (await Promise.all(files.toSorted().map(read))).flat();
  }

  /** Clients that ask at the same time share one run of the commands. */
  return function listStarters(): Promise<WorkspaceStarter[]> {
    running ??= list().finally(() => {
      running = null;
    });
    return running;
  };
}

let listStarters: ReturnType<typeof createWorkspaceStarters> | null = null;

export async function listStartersRequest(
  msg: { requestId: string },
  logger: { warn: (details: object, message: string) => void },
): Promise<SessionOutboundMessage> {
  listStarters ??= createWorkspaceStarters({
    directory: join(resolvePaseoHome(), "workspace-starters"),
    warn: (path, problem) => logger.warn({ path, problem }, "Workspace starter has a problem"),
  });
  return {
    type: "workspace.starters.list.response",
    payload: { requestId: msg.requestId, starters: await listStarters() },
  };
}
