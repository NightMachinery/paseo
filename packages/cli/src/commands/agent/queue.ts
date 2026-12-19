import { stripVTControlCharacters } from "node:util";
import { Command, Option } from "commander";
import { summarizeAgentQueue } from "@getpaseo/protocol/agent-queue";
import type { AgentQueueMissReason, AgentQueueSummary } from "@getpaseo/protocol/messages";
// YPaseo fork: see YPASEO.md (queue-batch-ui).
import { describeAgentQueueEditRefusal } from "@getpaseo/protocol/ypaseo/agent-queue-edit";
import { connectToDaemon } from "../../utils/client.js";
import { addJsonAndDaemonHostOptions } from "../../utils/command-options.js";
import { withOutput, type CommandOptions, type OutputSchema } from "../../output/index.js";

type QueueItem = AgentQueueSummary["items"][number];

export function queueSourceLabel(source: QueueItem["source"]): string {
  switch (source.kind) {
    case "user":
      return "person";
    case "change_request_update":
      return "change request update";
    default:
      return stripVTControlCharacters(
        source.title ? `${source.title} (${source.agentId})` : source.agentId,
      ).replace(/[\r\n\u2028\u2029]/g, " ");
  }
}

/** YPaseo fork: see YPASEO.md (queue-batch-ui). Which turn a message runs in, and with how many. */
function turnLabel(turn: number | undefined, turnSize: number): string {
  if (turn === undefined) return "";
  return turnSize > 1 ? `${turn} (together, ${turnSize})` : `${turn}`;
}

const queueSchema: OutputSchema<QueueItem> = {
  idField: "messageId",
  columns: [
    { header: "POSITION", field: "position" },
    // YPaseo fork: see YPASEO.md (queue-batch-ui).
    {
      header: "TURN",
      field: ({ turn, turnSize = 1 }) => turnLabel(turn, turnSize),
    },
    { header: "MESSAGE ID", field: "messageId" },
    { header: "STATE", field: "state" },
    { header: "SOURCE", field: ({ source }) => queueSourceLabel(source) },
    { header: "MESSAGE", field: ({ firstLine }) => stripVTControlCharacters(firstLine) },
  ],
};

interface QueueActionResult {
  agentId: string;
  messageId?: string;
  resumed?: boolean;
  status: string;
}

const actionSchema: OutputSchema<QueueActionResult> = {
  idField: ({ agentId, messageId }) => messageId ?? agentId,
  columns: [{ header: "STATUS", field: "status" }],
  renderHuman: (result) => (result.type === "single" ? result.data.status : ""),
};

async function forAgent<T>(
  agent: string,
  options: CommandOptions,
  action: (client: Awaited<ReturnType<typeof connectToDaemon>>, agentId: string) => Promise<T>,
): Promise<T> {
  const client = await connectToDaemon({ target: options.daemonTarget });
  try {
    const target = await client.fetchAgent({ agentId: agent });
    if (!target) throw { code: "AGENT_NOT_FOUND", message: `Agent not found: ${agent}` };
    return await action(client, target.agent.id);
  } finally {
    await client.close().catch(() => {});
  }
}

function queueActionError(messageId: string, reason: AgentQueueMissReason): Error {
  return new Error(
    reason === "already_dispatching"
      ? `Message ${messageId} is already dispatching.`
      : `Message ${messageId} is no longer in the queue.`,
  );
}

export function createQueueCommand(): Command {
  const queue = new Command("queue").description("View and manage an agent's message queue");
  const subcommand = (name: string, description: string) =>
    addJsonAndDaemonHostOptions(queue.command(name).description(description)).argument(
      "<agent>",
      "Agent ID, prefix, or name",
    );

  subcommand(
    "ls",
    "List queued messages in queue order; TURN is the turn each runs in, and messages that share one are sent together",
  ).action(
    withOutput<QueueItem, [string]>((agent, options) =>
      forAgent(agent, options, async (client, id) => {
        const summary = summarizeAgentQueue(await client.listAgentQueue(id));
        return { type: "list" as const, data: summary.items, schema: queueSchema };
      }),
    ),
  );

  // YPaseo fork: see YPASEO.md (queue-batch-ui).
  subcommand("batchable", "Let a queued message be sent together with the other batchable ones")
    .argument("<messageId>", "Queued message ID")
    .argument("<on|off>", "on: send it with the batch; off: send it on its own")
    .action(
      withOutput<QueueActionResult, [string, string, string]>((agent, messageId, value, options) =>
        forAgent(agent, options, async (client, agentId) => {
          if (value !== "on" && value !== "off") throw new Error("Expected on or off.");
          const result = await client.editAgentQueueItem(agentId, messageId, {
            kind: "batchable",
            batchable: value === "on",
          });
          if (!result.edited) throw new Error(describeAgentQueueEditRefusal(result.reason));
          const status = value === "on" ? "Sent with the batch." : "Sent on its own.";
          return {
            type: "single" as const,
            data: { agentId, messageId, status },
            schema: actionSchema,
          };
        }),
      ),
    );

  subcommand("move", "Move a queued message one place up or down in the delivery order")
    .argument("<messageId>", "Queued message ID")
    .argument("<up|down>", "Direction")
    .option("--batch", "Move the whole batch the message is in")
    .action(
      withOutput<QueueActionResult, [string, string, string]>(
        (agent, messageId, direction, options) =>
          forAgent(agent, options, async (client, agentId) => {
            if (direction !== "up" && direction !== "down") throw new Error("Expected up or down.");
            const result = await client.editAgentQueueItem(agentId, messageId, {
              kind: "move",
              direction,
              scope: options.batch ? "turn" : "message",
            });
            if (!result.edited) throw new Error(describeAgentQueueEditRefusal(result.reason));
            return {
              type: "single" as const,
              data: { agentId, messageId, status: `Moved ${direction}.` },
              schema: actionSchema,
            };
          }),
      ),
    );

  subcommand("cancel", "Withdraw a queued message")
    .argument("<messageId>", "Queued message ID")
    .action(
      withOutput<QueueActionResult, [string, string]>((agent, messageId, options) =>
        forAgent(agent, options, async (client, agentId) => {
          const result = await client.withdrawAgentQueueItem(agentId, messageId);
          if (!result.withdrawn) throw queueActionError(messageId, result.reason);
          return {
            type: "single" as const,
            data: { agentId, messageId, status: "Message canceled." },
            schema: actionSchema,
          };
        }),
      ),
    );

  subcommand("send-now", "Send this message now, alone; the rest of the queue keeps its order")
    .argument("<messageId>", "Queued message ID")
    .addOption(
      new Option("--behavior <behavior>", "How to deliver during a running turn")
        .choices(["steer", "interrupt"])
        .default("steer"),
    )
    .action(
      withOutput<QueueActionResult, [string, string]>((agent, messageId, options) =>
        forAgent(agent, options, async (client, agentId) => {
          const behavior = options.behavior === "interrupt" ? "interrupt" : "steer";
          const result = await client.promoteAgentQueueItem(agentId, messageId, behavior);
          if (!result.promoted) throw queueActionError(messageId, result.reason);
          return {
            type: "single" as const,
            data: { agentId, messageId, status: "Message released for immediate delivery." },
            schema: actionSchema,
          };
        }),
      ),
    );

  subcommand("resume", "Release a held queue for normal delivery").action(
    withOutput<QueueActionResult, [string]>((agent, options) =>
      forAgent(agent, options, async (client, agentId) => {
        // COMPAT(agentQueueResume): added after v0.18.2, remove once the minimum host version supports resume.
        if (client.getLastServerInfoMessage()?.features?.agentQueueResume !== true) {
          throw new Error("Update the host to resume an agent's message queue.");
        }
        const resumed = await client.resumeAgentQueue(agentId);
        return {
          type: "single" as const,
          data: { agentId, resumed, status: resumed ? "Queue resumed." : "Queue is not held." },
          schema: actionSchema,
        };
      }),
    ),
  );

  return queue;
}
