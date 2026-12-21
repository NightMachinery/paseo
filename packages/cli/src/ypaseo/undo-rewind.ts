import { createInterface } from "node:readline/promises";
import type { CommandOptions } from "../output/index.js";
import { connectToDaemon } from "../utils/client.js";
import { resolveAgentEntry } from "../utils/agent-directory.js";

export async function undoRewind(id: string, options: CommandOptions & { yes?: boolean }) {
  const client = await connectToDaemon({ target: options.daemonTarget });
  try {
    if (!client.getLastServerInfoMessage()?.features?.rewindUndo)
      throw new Error("Update the host to undo rewinds.");
    const agent = await resolveAgentEntry(client, id);
    if (!agent) throw new Error("Agent not found.");
    const preview = await client.previewRewind(agent.id);
    const messages = (n: number) => (n === 1 ? "1 message" : n + " messages");
    console.error(
      `Restore ${messages(preview.messages)} (${preview.rows} rows, ${preview.minutes} min). Any running turn will stop.`,
    );
    if (preview.later)
      console.error(
        `${messages(preview.later)} since then will be passed along with the agent’s final replies.`,
      );
    if (!options.yes) {
      if (!process.stdin.isTTY) throw new Error("Use --yes to confirm undo without a terminal.");
      const prompt = createInterface({ input: process.stdin, output: process.stderr });
      try {
        if (!/^y(es)?$/i.test((await prompt.question("Undo rewind? [y/N] ")).trim())) return;
      } finally {
        prompt.close();
      }
    }
    await client.undoRewind(agent.id, preview.token);
    console.log("Rewind undone.");
  } finally {
    await client.close();
  }
}
