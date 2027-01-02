// YPaseo fork: see YPASEO.md (provider modes). Runs the real `codex` against a local model that asks
// for one command, and looks whether the command could write outside the chat's folder. Its home
// allows the folder only. Run with: npx vitest run codex-config-mode.local
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { removeTempDirSync } from "../../../test-utils/temp-dir.js";
import { createTestLogger } from "../../../test-utils/test-logger.js";
import type { AgentClient, AgentSession } from "../agent-sdk-types.js";
import { buildProviderRegistry } from "../provider-registry.js";

// oxlint-disable-next-line paseo/no-raw-temp-fs -- Codex may always write to the temp folder, so this one is in the home folder.
const root = realpathSync(mkdtempSync(path.join(os.homedir(), ".codex-config-mode-")));
const home = path.join(root, "home");
const cwd = path.join(root, "chat");
const outside = path.join(root, "outside");
const inside = path.join(cwd, "inside");

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    if (req.method !== "POST") return void res.writeHead(404).end();
    const input = (JSON.parse(body) as { input: { type: string }[] }).input;
    const isAnswer = input.at(-1)?.type === "function_call_output";
    const id = `item-${input.length}`;
    const cmd = `echo x > ${inside}; echo x > ${outside}`;
    const item = isAnswer
      ? { type: "message", role: "assistant", id, content: [{ type: "output_text", text: "ok" }] }
      : {
          type: "function_call",
          id,
          call_id: id,
          name: "exec_command",
          arguments: JSON.stringify({ cmd }),
        };
    const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2 };
    res.setHeader("content-type", "text/event-stream");
    for (const event of [
      { type: "response.created", response: { id } },
      { type: "response.output_item.done", item },
      { type: "response.completed", response: { id, usage } },
    ])
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
});

function configure(profile: string, port: number): void {
  writeFileSync(
    path.join(home, "config.toml"),
    `model = "mock-model"
model_provider = "mock"
approval_policy = "never"
default_permissions = "${profile}"
[permissions.${profile}.filesystem]
":minimal" = "read"
":root" = "read"
[permissions.${profile}.filesystem.":workspace_roots"]
"." = "write"
[permissions.${profile}.network]
enabled = false
[model_providers.mock]
name = "mock"
base_url = "http://127.0.0.1:${port}/v1"
wire_api = "responses"
`,
  );
}

function client(modes?: string[]): AgentClient {
  // A recorder between Paseo and Codex, to see what is named.
  const tap = path.join(root, "tap.mjs");
  return buildProviderRegistry(createTestLogger(), {
    providerOverrides: {
      codex: { env: { CODEX_HOME: home }, command: [process.execPath, tap], modes },
    },
  }).codex.createClient(createTestLogger());
}

/** Whether a turn's command could write outside the folder. It can always write inside it. */
async function canLeave(session: AgentSession): Promise<boolean> {
  for (const file of [inside, outside]) rmSync(file, { force: true });
  await session.run("go");
  expect(existsSync(inside)).toBe(true);
  return existsSync(outside);
}

const start = (from: AgentClient, modeId?: string) =>
  from.createSession({ provider: "codex", cwd, modeId, model: "mock-model" });

describe.runIf(process.platform === "darwin")("Codex mode As configured (real app-server)", () => {
  let port = 0;
  beforeAll(async () => {
    for (const folder of [home, cwd]) mkdirSync(folder, { recursive: true });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    port = (server.address() as { port: number }).port;
    configure("folder", port);
    writeFileSync(
      path.join(root, "tap.mjs"),
      `import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
const codex = spawn("codex", process.argv.slice(2), { stdio: ["pipe", "inherit", "inherit"] });
process.stdin.on("data", (data) => { appendFileSync(${JSON.stringify(path.join(root, "sent"))}, data); codex.stdin.write(data); });
process.stdin.on("end", () => codex.stdin.end());
codex.on("exit", (code) => process.exit(code ?? 1));
process.on("SIGTERM", () => codex.kill());
`,
    );
  });
  afterAll(() => {
    server.close();
    removeTempDirSync(root);
  });

  test("a new chat names nothing and stays in its folder", async () => {
    const session = await start(client(["config"]));
    try {
      expect(await session.getCurrentMode()).toBe("config");
      expect((await session.getAvailableModes()).map(({ id }) => id)).toEqual(["config"]);
      expect(await canLeave(session)).toBe(false);
      const sent = readFileSync(path.join(root, "sent"), "utf8");
      expect(sent).toContain('"method":"turn/start"');
      expect(sent).not.toMatch(/"(approvalPolicy|approvalsReviewer|sandbox|sandboxPolicy)"/);
      await expect(session.setMode("full-access")).rejects.toThrow(/does not offer/);
      expect(await canLeave(session)).toBe(false);
    } finally {
      await session.close();
    }
    await expect(start(client(["config"]), "full-access")).rejects.toThrow(/does not offer/);
  }, 60_000);

  test("a switch from Full Access brings the limit back, also after a restart", async () => {
    const any = client();
    let session = await start(any, "full-access");
    try {
      expect(await canLeave(session)).toBe(true);
      await session.setMode("config");
      const id = session.id;
      expect(await canLeave(session)).toBe(false);
      expect(session.id).toBe(id);
      const handle = session.describePersistence()!;
      await session.close();
      session = await any.resumeSession(handle, { cwd });
      expect(await session.getCurrentMode()).toBe("config");
      expect(await canLeave(session)).toBe(false);
    } finally {
      await session.close();
    }
  }, 60_000);

  test("an old Full Access chat is limited once the host offers only this mode", async () => {
    const old = await start(client(), "full-access");
    expect(await canLeave(old)).toBe(true);
    const handle = old.describePersistence()!;
    await old.close();
    configure("renamed", port);
    const session = await client(["config"]).resumeSession(handle, { cwd });
    try {
      expect(await session.getCurrentMode()).toBe("config");
      expect(await canLeave(session)).toBe(false);
      const { messageId } = (await history(session)).find(({ type }) => type === "user_message")!;
      await session.revertConversation?.({ messageId: messageId! });
      expect(await canLeave(session)).toBe(false);
    } finally {
      await session.close();
      configure("folder", port);
    }
  }, 60_000);
});

async function history(session: AgentSession) {
  const items: { type: string; messageId?: string }[] = [];
  for await (const event of session.streamHistory())
    if (event.type === "timeline") items.push(event.item as never);
  return items;
}
