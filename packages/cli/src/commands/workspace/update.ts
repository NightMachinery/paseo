// YPaseo fork: see YPASEO.md (compaction limits).
import type { Command } from "commander";
import {
  COMPACTION_PROGRAM_NAMES,
  COMPACTION_PROGRAMS,
  type CompactionNumbers,
  type CompactionProgram,
  workspaceCompaction,
  workspaceCompactionPatch,
} from "@getpaseo/protocol/ypaseo/compaction";
import { connectToDaemon, getDaemonHost } from "../../utils/client.js";
import type { CommandError, ListResult, OutputSchema } from "../../output/index.js";
import {
  compactionChoices,
  type CompactionOptions,
  hostCompactionPrograms,
} from "../../ypaseo/compaction.js";

interface WorkspaceLimitRow {
  program: string;
  compactAt: number | string;
  compactAfterReply: number | string;
}

const schema: OutputSchema<WorkspaceLimitRow> = {
  idField: "program",
  columns: [
    { header: "CHATS", field: "program", width: 14 },
    { header: "COMPACT AT", field: "compactAt", width: 12 },
    { header: "AFTER A REPLY", field: "compactAfterReply", width: 14 },
  ],
};

export interface WorkspaceUpdateOptions extends CompactionOptions {
  host?: string;
  daemonTarget: import("../../utils/daemon-target.js").DaemonTarget;
  program?: CompactionProgram;
}

function row(program: string, numbers: CompactionNumbers | undefined): WorkspaceLimitRow {
  return {
    program,
    compactAt: numbers?.compactAt ?? "default",
    compactAfterReply: numbers?.afterReply ?? "default",
  };
}

async function findWorkspace(
  client: Awaited<ReturnType<typeof connectToDaemon>>,
  workspaceId: string,
) {
  let cursor: string | undefined;
  do {
    const { entries, pageInfo } = await client.fetchWorkspaces({
      filter: { includeBackground: true },
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    const found = entries.find((entry) => entry.id === workspaceId);
    if (found) return found;
    cursor = pageInfo.nextCursor ?? undefined;
  } while (cursor);
  return undefined;
}

export async function runWorkspaceUpdateCommand(
  workspaceId: string,
  options: WorkspaceUpdateOptions,
  _command: Command,
): Promise<ListResult<WorkspaceLimitRow>> {
  const choices = compactionChoices(options, options.program);
  const host = getDaemonHost({ target: options.daemonTarget });
  const client = await connectToDaemon({ target: options.daemonTarget }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    throw {
      code: "DAEMON_NOT_RUNNING",
      message: `Cannot connect to daemon at ${host}: ${message}`,
      details: "Start the daemon with: paseo daemon start",
    } satisfies CommandError;
  });
  try {
    hostCompactionPrograms(client);
    const workspace = await findWorkspace(client, workspaceId);
    if (!workspace)
      throw {
        code: "WORKSPACE_NOT_FOUND",
        message: `Workspace not found: ${workspaceId}`,
        details: 'Use "paseo workspace ls --background" to list workspaces',
      } satisfies CommandError;
    let metadata: Record<string, unknown> | null | undefined = workspace.metadata;
    if (Object.keys(choices).length > 0) {
      const patch = workspaceCompactionPatch(metadata, choices, options.program);
      metadata = await client.setWorkspaceMetadata(
        workspaceId,
        patch as Parameters<typeof client.setWorkspaceMetadata>[1],
      );
    }
    const { programs, ...own } = workspaceCompaction(metadata);
    return {
      type: "list",
      schema,
      data: [
        row("all", own),
        ...COMPACTION_PROGRAMS.filter((program) => programs?.[program]).map((program) =>
          row(COMPACTION_PROGRAM_NAMES[program], programs?.[program]),
        ),
      ],
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}
