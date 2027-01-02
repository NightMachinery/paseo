import { type Command, Option } from "commander";
import type { AgentActiveTurnBehavior, AgentMessageDisposition } from "@getpaseo/protocol/messages";
import { collectMultiple } from "../../utils/command-options.js";
import { connectToDaemon } from "../../utils/client.js";
import type { AgentMessageReceipt } from "@getpaseo/client/internal/daemon-client";
import type {
  CommandOptions,
  SingleResult,
  OutputSchema,
  CommandError,
} from "../../output/index.js";
import { readRecordings, uploadRecordings } from "../../ypaseo/send-audio.js"; // YPaseo fork: see YPASEO.md (voice messages)
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";

/** Result type for agent send command */
export interface AgentSendResult {
  agentId: string;
  status: "queued" | "sent" | "completed" | "timeout" | "permission" | "error";
  /** How the host delivered the message when it did not stay queued. */
  disposition?: AgentMessageDisposition;
  /** What the host applied to an agent's message with a running turn. */
  activeTurnBehavior?: AgentActiveTurnBehavior;
  message: string;
}

/** Schema for agent send output */
export const agentSendSchema: OutputSchema<AgentSendResult> = {
  idField: "agentId",
  columns: [
    { header: "AGENT ID", field: "agentId", width: 12 },
    { header: "STATUS", field: "status", width: 12 },
    { header: "MESSAGE", field: "message", width: 40 },
  ],
};

export interface AgentSendOptions extends CommandOptions {
  behavior?: AgentActiveTurnBehavior;
  /** YPaseo fork: see YPASEO.md (queue-own-turn). Absent: the daemon's default. */
  batchable?: boolean;
  mode?: string;
  wait?: boolean;
  image?: string[];
  /** YPaseo fork: see YPASEO.md (voice messages). */
  audio?: string[];
  audioText?: string[];
  prompt?: string;
  promptFile?: string;
}

const SEND_BEHAVIORS = ["interrupt", "steer", "queue"] as const satisfies AgentActiveTurnBehavior[];

/** YPaseo: the default for `--behavior` when the flag is absent. */
export const SEND_BEHAVIOR_ENV = "PASEO_SEND_BEHAVIOR";

/**
 * YPaseo: `--behavior`, else `$PASEO_SEND_BEHAVIOR`, else `steer` for a person and nothing for an
 * agent (the daemon applies `agents.defaultSendBehavior`, which queues unless set). Upstream defaults to
 * `interrupt` for a person; an interrupt that lands during a Claude tool call makes Claude Code
 * tell the agent its tool call was rejected and to stop. An empty variable counts as unset.
 */
export function resolveSendBehavior(
  explicit: AgentActiveTurnBehavior | undefined,
  env: NodeJS.ProcessEnv = process.env,
): AgentActiveTurnBehavior | undefined {
  if (explicit) return explicit;
  const fromEnv = env[SEND_BEHAVIOR_ENV]?.trim();
  if (!fromEnv) return env.PASEO_AGENT_ID?.trim() ? undefined : "steer";
  if ((SEND_BEHAVIORS as readonly string[]).includes(fromEnv)) {
    return fromEnv as AgentActiveTurnBehavior;
  }
  const error: CommandError = {
    code: "INVALID_SEND_BEHAVIOR",
    message: `${SEND_BEHAVIOR_ENV} is "${fromEnv}"; it must be one of: ${SEND_BEHAVIORS.join(", ")}`,
    details: `Unset ${SEND_BEHAVIOR_ENV} or pass --behavior to override it. Nothing was sent.`,
  };
  throw error;
}

export function addSendOptions(cmd: Command): Command {
  return (
    cmd
      .description("Send a message/task to an existing agent")
      .argument("<id>", "Agent ID (or prefix)")
      .argument("[prompt]", "The message to send")
      .option("--prompt <text>", "Provide the message inline as a flag")
      .option("--mode <mode>", "Request a provider-specific session mode for this prompt")
      .option("--prompt-file <path>", "Read the message from a UTF-8 text file")
      .option("--image <path>", "Attach image(s) to the message", collectMultiple, [])
      // YPaseo fork: see YPASEO.md (voice messages).
      .option(
        "--audio <path>",
        "Attach a recording for a model that hears (WAV, MP3, M4A, WebM or Ogg, up to 25 MB). Repeatable; the message may have no text then",
        collectMultiple,
        [],
      )
      .option(
        "--audio-text <text>",
        "What was said in a recording, for the reader and for a model that cannot hear; a model that hears does not get it. Repeatable: the first belongs to the first --audio; an empty one skips it",
        collectMultiple,
        [],
      )
      .addOption(
        new Option(
          "--behavior <behavior>",
          `Queue by default; use steer for something the recipient must see now. Default: $${SEND_BEHAVIOR_ENV} if set, else the recipient setting, then agents.defaultSendBehavior (queue unless set) from an agent (PASEO_AGENT_ID set) and steer from a person. queue: run after the running turn and earlier queued messages. steer: join the running turn now. interrupt: replace it`,
        ).choices([...SEND_BEHAVIORS]),
      )
      // YPaseo fork: see YPASEO.md (queue-own-turn).
      .option(
        "--batchable",
        "Let this message share a turn with adjacent batchable messages. On a steer or interrupt, carry the batchable messages at the head of the queue along",
      )
      .option("--no-batchable", "Give this message a turn of its own")
      .option("--no-wait", "Return immediately without waiting for completion")
  );
}

/**
 * Read image files and convert them to base64 data URIs
 */
async function readImageFiles(
  imagePaths: string[],
): Promise<Array<{ data: string; mimeType: string }>> {
  return Promise.all(
    imagePaths.map(async (path) => {
      try {
        const buffer = await readFile(path);
        const ext = extname(path).toLowerCase();

        let mimeType = "image/jpeg";
        switch (ext) {
          case ".png":
            mimeType = "image/png";
            break;
          case ".jpg":
          case ".jpeg":
            mimeType = "image/jpeg";
            break;
          case ".gif":
            mimeType = "image/gif";
            break;
          case ".webp":
            mimeType = "image/webp";
            break;
          default:
            mimeType = "image/jpeg";
        }

        return { data: buffer.toString("base64"), mimeType };
      } catch (err) {
        if (err && typeof err === "object" && "code" in err) throw err;
        const message = err instanceof Error ? err.message : String(err);
        throw {
          code: "IMAGE_READ_ERROR",
          message: `Failed to read image file: ${path}`,
          details: message,
        } satisfies CommandError;
      }
    }),
  );
}

async function resolvePromptInput(options: {
  promptArgument: string | undefined;
  promptOption: string | undefined;
  promptFile: string | undefined;
  mayBeEmpty?: boolean;
}): Promise<string> {
  const promptText = options.promptArgument?.trim();
  const promptOptionText = options.promptOption?.trim();
  const promptFilePath = options.promptFile?.trim();
  const providedSourceCount = [promptText, promptOptionText, promptFilePath].filter(Boolean).length;

  if (providedSourceCount > 1) {
    const error: CommandError = {
      code: "CONFLICTING_PROMPT_INPUT",
      message: "Provide exactly one of prompt argument, --prompt, or --prompt-file",
    };
    throw error;
  }

  if (promptText) {
    return options.promptArgument as string;
  }

  if (promptOptionText) {
    return options.promptOption as string;
  }

  if (!promptFilePath) {
    if (options.mayBeEmpty) return "";
    const error: CommandError = {
      code: "MISSING_PROMPT",
      message: "A prompt is required",
      details:
        "Usage: paseo agent send [options] <id> [prompt] | --prompt <text> | --prompt-file <path>",
    };
    throw error;
  }

  try {
    return await readFile(resolve(promptFilePath), "utf8");
  } catch (err) {
    if (err && typeof err === "object" && "code" in err) throw err;
    const message = err instanceof Error ? err.message : String(err);
    const error: CommandError = {
      code: "PROMPT_FILE_READ_ERROR",
      message: `Failed to read prompt file: ${promptFilePath}`,
      details: message,
    };
    throw error;
  }
}

type SendWaitState = Awaited<
  ReturnType<Awaited<ReturnType<typeof connectToDaemon>>["waitForFinish"]>
>;

function buildSendResult(agentIdArg: string, state: SendWaitState): AgentSendResult {
  const agentId = state.final?.id ?? agentIdArg;
  if (state.status === "timeout") {
    return { agentId, status: "timeout", message: "Timed out waiting for agent to finish" };
  }
  if (state.status === "permission") {
    return { agentId, status: "permission", message: "Agent is waiting for permission" };
  }
  if (state.status === "error") {
    return {
      agentId,
      status: "error",
      message: state.error ?? "Agent finished with error",
    };
  }
  return { agentId, status: "completed", message: "Agent completed processing the message" };
}

export function buildNoWaitResult(agentId: string, receipt: AgentMessageReceipt): AgentSendResult {
  return {
    agentId,
    status: receipt.deliveryStatus ?? "sent",
    ...(receipt.disposition ? { disposition: receipt.disposition } : {}),
    ...(receipt.activeTurnBehavior ? { activeTurnBehavior: receipt.activeTurnBehavior } : {}),
    message: sendReceiptMessage(receipt),
  };
}

function sendReceiptMessage(receipt: AgentMessageReceipt): string {
  if (receipt.deliveryStatus !== "queued") {
    return receipt.guidance ?? "Message sent, not waiting for completion";
  }
  // COMPAT(agentActiveTurnBehaviors): added in v0.17.2, remove after 2027-05-22 once daemon
  // floor >= v0.17.2. Older hosts return no guidance.
  return receipt.guidance ?? "Message queued for delivery after the current turn ends";
}

export async function runSendCommand(
  agentIdArg: string,
  prompt: string | undefined,
  options: AgentSendOptions,
  _command: Command,
): Promise<SingleResult<AgentSendResult>> {
  // Validate arguments
  if (!agentIdArg || agentIdArg.trim().length === 0) {
    const error: CommandError = {
      code: "MISSING_AGENT_ID",
      message: "Agent ID is required",
      details: "Usage: paseo agent send [options] <id> [prompt]",
    };
    throw error;
  }

  const promptInput = await resolvePromptInput({
    promptArgument: prompt,
    promptOption: options.prompt,
    promptFile: options.promptFile,
    mayBeEmpty: Boolean(options.audio?.length),
  });
  const recordings = await readRecordings(options.audio, options.audioText); // YPaseo fork: see YPASEO.md (voice messages)

  // Before connecting: an invalid $PASEO_SEND_BEHAVIOR sends nothing.
  const activeTurnBehavior = resolveSendBehavior(options.behavior);

  const client = await connectToDaemon({ target: options.daemonTarget });

  try {
    // Read image files if provided
    const images =
      options.image && options.image.length > 0 ? await readImageFiles(options.image) : undefined;

    const attachments = await uploadRecordings(client, agentIdArg, recordings); // YPaseo fork: see YPASEO.md (voice messages)

    const sourceAgentId = process.env.PASEO_AGENT_ID?.trim() || undefined;
    // Send the message
    const receipt = await client.sendAgentMessage(agentIdArg, promptInput, {
      images,
      ...(attachments.length ? { attachments } : {}),
      sourceAgentId,
      activeTurnBehavior,
      batchable: options.batchable,
      ...(options.mode !== undefined ? { sessionMode: options.mode } : {}),
    });

    // If --no-wait, return immediately
    if (options.wait === false) {
      await client.close();

      return {
        type: "single",
        data: buildNoWaitResult(agentIdArg, receipt),
        schema: agentSendSchema,
      };
    }

    const state = await client.waitForFinish(agentIdArg, 600000); // 10 minute timeout
    await client.close();

    return {
      type: "single",
      data: buildSendResult(agentIdArg, state),
      schema: agentSendSchema,
    };
  } catch (err) {
    await client.close().catch(() => {});

    // Re-throw CommandError as-is
    if (err && typeof err === "object" && "code" in err) {
      throw err;
    }

    const message = err instanceof Error ? err.message : String(err);
    const error: CommandError = {
      code: "SEND_FAILED",
      message: `Failed to send message: ${message}`,
    };
    throw error;
  }
}
