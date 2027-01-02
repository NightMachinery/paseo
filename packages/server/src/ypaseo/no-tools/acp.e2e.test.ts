import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { createTestPaseoDaemon } from "../../server/test-utils/paseo-daemon.js";
import { DaemonClient } from "../../server/test-utils/daemon-client.js";

import { createTestAgentClient } from "../../server/test-utils/fake-agent-client.js";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";

test("noTools survives daemon restart and reload with mode and model overrides", async () => {
  const root = await createTempDir("no-tools-restart-", { cleanup: "manual" });
  const cwd = join(root, "project");
  await mkdir(cwd);
  const provider = createTestAgentClient("claude", { supportsMcpServers: true });
  provider.capabilities.supportsNoTools = true;
  const created = vi.spyOn(provider, "createSession");
  const resumed = vi.spyOn(provider, "resumeSession");
  const launch = () =>
    createTestPaseoDaemon({
      agentClients: { claude: provider },
      paseoHomeRoot: join(root, "home"),
      cleanup: false,
      mcpEnabled: true,
    });
  let id: string | undefined;
  try {
    for (const restart of [false, true]) {
      const daemon = await launch();
      const client = new DaemonClient({ url: "ws://127.0.0.1:" + daemon.port + "/ws" });
      try {
        await client.connect();
        await client.fetchAgents({ subscribe: {} });
        if (!restart) {
          const result = await client.scheduleCreate({
            prompt: "review",
            cadence: { type: "cron", expression: "0 1 * * *" },
            runOnCreate: false,
            target: {
              type: "new-agent",
              config: {
                provider: "claude",
                cwd,
                noTools: true,
                archiveOnFinish: false,
                systemPrompt: "Only releases",
                mcpServers: { external: { type: "stdio", command: "unused" } },
              },
            },
          });
          const run = (await client.scheduleRunOnce({ id: result.schedule!.id })).schedule!.runs[0];
          expect(run.status).toBe("succeeded");
          id = run.agentId ?? undefined;
        } else {
          await client.sendMessage(id!, "again");
          expect((await client.waitForFinish(id!, 10000)).status).toBe("idle");
          await daemon.daemon.agentManager.reloadAgentSession(id!, {
            noTools: false,
            modeId: "default",
            model: "changed",
          });
        }
      } finally {
        await client.close();
        await daemon.close();
      }
    }
    expect(resumed.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const [config, context] of [
      ...created.mock.calls,
      ...resumed.mock.calls.map(
        ([, overrides, launchContext]) => [overrides, launchContext] as const,
      ),
    ]) {
      expect(config).toMatchObject({ noTools: true, systemPrompt: "Only releases" });
      expect(config?.mcpServers).toBeUndefined();
      expect(config?.pluginAppendSystemPrompt).toBeUndefined();
      expect(config?.daemonAppendSystemPrompt).toBeUndefined();
      expect(context).toEqual({ agentId: id, env: {} });
    }
  } finally {
    await removeTempDir(root);
  }
}, 60000);

const peer = String.raw`
const {appendFileSync}=require("node:fs");
function send(message){process.stdout.write(JSON.stringify({jsonrpc:"2.0",...message})+"\n");}
require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
 appendFileSync(process.argv[2],line+"\n");
 const {id,method,params}=JSON.parse(line);
 if(!method||id===undefined)return;
 const sessionId="text-only";
 if(method==="initialize")return send({id,result:{protocolVersion:1,agentCapabilities:{loadSession:true,mcpCapabilities:{http:true}},authMethods:[]}});
 if(method==="session/new")return send({id,result:{sessionId}});
 if(method!=="session/prompt")return send({id,result:{}});
 const text=params.prompt.map(b=>b.text).join("");
 const toolCall={toolCallId:"tool",title:"read",status:"pending"};
 if(text.includes("permission")){
  send({id:"permission",method:"session/request_permission",params:{sessionId,toolCall,options:[{kind:"allow_once",optionId:"yes",name:"yes"}]}});
  return;
 }
 if(text.includes("tool_call"))send({method:"session/update",params:{sessionId,update:{sessionUpdate:"tool_call",...toolCall}}});
 send({method:"session/update",params:{sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:'{"release":"1"}'}}}});
 send({id,result:{stopReason:"end_turn"}});
});
`;

test("noTools ACP schedules restrict the connection and reject calls and permission requests", async () => {
  const cwd = await createTempDir("no-tools-acp-", { cleanup: "manual" });
  const script = join(cwd, "agent.cjs");
  const log = join(cwd, "requests");
  await writeFile(script, peer);
  const daemon = await createTestPaseoDaemon({
    mcpEnabled: true,
    pluginsEnabled: false,
    providerOverrides: {
      textonly: {
        extends: "acp",
        label: "Text only",
        command: [process.execPath, script, log],
        options: { noTools: true, supportsMcpServers: false },
      },
    },
  });
  const client = new DaemonClient({ url: "ws://127.0.0.1:" + daemon.port + "/ws" });
  try {
    await client.connect();
    expect(client.getLastServerInfoMessage()?.features?.noToolsSchedules).toBe(true);
    const schema = {
      type: "object",
      properties: { release: { type: "string" } },
      required: ["release"],
      additionalProperties: false,
    };
    const created = await client.scheduleCreate({
      prompt: "hello",
      cadence: { type: "cron", expression: "0 1 * * *" },
      runOnCreate: false,
      target: {
        type: "new-agent",
        config: {
          provider: "textonly",
          cwd,
          archiveOnFinish: false,
          noTools: true,
          answerSchema: schema,
          providerOptions: {
            auto_accept: true,
            supportsMcpServers: true,
            clientCapabilities: { terminal: true, fs: { readTextFile: true, writeTextFile: true } },
          },
          mcpServers: { external: { type: "stdio", command: "unused" } },
        },
      },
    });
    const id = created.schedule!.id;
    for (const prompt of ["hello", "tool_call", "permission"]) {
      await client.scheduleUpdate({ id, prompt });
      const result = await client.scheduleRunOnce({ id });
      const run = result.schedule!.runs.at(-1);
      if (prompt === "hello")
        expect(run).toMatchObject({ status: "succeeded", output: '{"release":"1"}' });
      else
        expect(run).toMatchObject({ status: "failed", error: expect.stringContaining("noTools") });
    }
    async function messages() {
      return (await readFile(log, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    }
    await expect.poll(messages, { timeout: 5_000 }).toContainEqual(
      expect.objectContaining({
        id: "permission",
        result: { outcome: { outcome: "cancelled" } },
      }),
    );
    const wire = await messages();
    for (const [method, expected] of [
      [
        "initialize",
        {
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
        },
      ],
      ["session/new", { mcpServers: [] }],
      ["session/prompt", { _meta: { "codexsub/textFormat": schema } }],
    ] as const) {
      const requests = wire.filter((message) => message.method === method);
      expect(requests.length).toBeGreaterThanOrEqual(3);
      for (const request of requests) expect(request.params).toMatchObject(expected);
    }
  } finally {
    await client.close();
    await daemon.close();
    await removeTempDir(cwd);
  }
}, 90000);
