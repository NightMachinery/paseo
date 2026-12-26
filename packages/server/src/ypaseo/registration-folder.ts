// YPaseo fork: see YPASEO.md. Programs on this machine add something to the host by putting a JSON
// file in a folder of $PASEO_HOME, which is read each time it is needed.
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { z } from "zod";

export type Command = [string, ...string[]];

export const localPath = z
  .string()
  .transform((path) => (path === "~" || path.startsWith("~/") ? homedir() + path.slice(1) : path))
  .refine(isAbsolute, "must be absolute or start with ~/");
/** A list of arguments, run without a shell. */
export const commandSchema = z.tuple([localPath], z.string());

export function explain(error: unknown): string {
  if (error instanceof z.ZodError) return z.prettifyError(error).replace(/\s*\n\s*/g, " ");
  return error instanceof Error ? error.message : String(error);
}

export interface Registration<T> {
  /** The file's name without `.json`. */
  id: string;
  path: string;
  file: T;
}

export function createRegistrationFolder<T>({
  directory,
  schema,
  warn,
}: {
  directory: string;
  schema: z.ZodType<T>;
  /** Told once about each problem of a file, not on every reading. */
  warn: (path: string, problem: string) => void;
}) {
  const reported = new Map<string, string>();

  function report(path: string, failure: unknown): void {
    const problem = explain(failure);
    if (reported.get(path) === problem) return;
    reported.set(path, problem);
    warn(path, problem);
  }

  async function read(name: string): Promise<Registration<T>[]> {
    const path = join(directory, name);
    try {
      const file = schema.parse(JSON.parse(await readFile(path, "utf8")));
      return [{ id: name.slice(0, -".json".length), path, file }];
    } catch (failure) {
      report(path, failure);
      return [];
    }
  }

  return {
    report,
    /** The file works again, so its next problem is news. */
    solved: (path: string) => void reported.delete(path),
    /** The usable files, by name. */
    async list(): Promise<Registration<T>[]> {
      const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") report(directory, error);
        return [];
      });
      const files = names.filter((name) => name.endsWith(".json") && !name.startsWith("."));
      return (await Promise.all(files.toSorted().map(read))).flat();
    },
  };
}
