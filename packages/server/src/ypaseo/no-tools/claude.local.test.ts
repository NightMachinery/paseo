import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, writeFile, access } from "node:fs/promises";
import { join, delimiter } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { claudeQuery } from "../../server/agent/providers/claude/query.js";
import { guardPrompt, noToolsOptions } from "./claude.js";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";

async function installedClaude() {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const file = join(dir, "claude");
    try {
      await access(file, 1);
      return file;
    } catch {
      continue;
    }
  }
}
const binary = await installedClaude();

test.skipIf(!binary)(
  "real Claude sends no planted file or project instructions to a local Messages API, including on resume",
  async () => {
    const root = await createTempDir("no-tools-api-", { cleanup: "manual" });
    const note = join(root, "note.txt");
    const word = "planted-" + randomUUID();
    const rule = "rule-" + randomUUID();
    const requests: string[] = [];
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      if (!req.url?.includes("/messages") || req.url.includes("count_tokens")) {
        res.writeHead(404).end();
        return;
      }
      requests.push(Buffer.concat(chunks).toString());
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of [
        {
          type: "message_start",
          message: {
            id: "msg_" + randomUUID(),
            type: "message",
            role: "assistant",
            model: "claude-sonnet-4-6",
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 1 },
          },
        },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "done" } },
        { type: "content_block_stop", index: 0 },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn", stop_sequence: null },
          usage: { output_tokens: 2 },
        },
        { type: "message_stop" },
      ])
        res.write("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
      res.end();
    });
    try {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing local API port");
      await writeFile(note, word);
      await writeFile(join(root, "CLAUDE.md"), rule);
      const home = join(root, "home");
      await mkdir(home);
      let previousMarker = "";
      async function record(variable: boolean, joiner: boolean, resume?: string) {
        requests.length = 0;
        const marker = randomUUID();
        const text = "Inspect " + marker + " @" + note + ' and @"' + note + '"';
        const options = noToolsOptions(
          { provider: "claude", model: "claude-sonnet-4-6", cwd: root },
          {
            pathToClaudeCodeExecutable: binary,
            resume,
            env: {
              HOME: home,
              PATH: process.env.PATH,
              CLAUDE_CONFIG_DIR: join(home, ".claude"),
              ANTHROPIC_API_KEY: "dummy",
              ANTHROPIC_BASE_URL: "http://127.0.0.1:" + address.port,
              CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
              CLAUDE_CODE_MAX_RETRIES: "0",
            },
          },
        );
        if (!variable && options.env) delete options.env.CLAUDE_CODE_DISABLE_ATTACHMENTS;
        const stream = claudeQuery(
          { prompt: joiner ? guardPrompt(text) : text, options },
          { noTools: variable && joiner },
        );
        let sessionId: string | undefined;
        try {
          for await (const message of stream) {
            if (message.type === "system" && message.subtype === "init")
              sessionId = message.session_id;
            if (message.type === "result") expect(message.subtype).toBe("success");
          }
        } finally {
          stream.close();
        }
        expect(sessionId).toBeTruthy();
        expect(requests.join("")).toContain(marker);
        if (resume) expect(requests.join("")).toContain(previousMarker);
        previousMarker = marker;
        for (const body of requests) {
          expect(body).not.toContain(rule);
          const parsed = JSON.parse(body);
          expect(
            (parsed.tools ?? []).every(
              (tool: { name: string }) => tool.name === "StructuredOutput",
            ),
          ).toBe(true);
          if (variable || joiner) expect(body).not.toContain(word);
        }
        if (!variable && !joiner) expect(requests.join("")).toContain(word);
        return sessionId;
      }
      await record(false, false);
      await record(true, false);
      await record(false, true);
      const sessionId = await record(true, true);
      await record(true, true, sessionId);
    } finally {
      server.closeAllConnections();
      server.close();
      await removeTempDir(root);
    }
  },
  120000,
);
