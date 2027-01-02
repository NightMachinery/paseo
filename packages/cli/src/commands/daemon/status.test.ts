import { describe, expect, test, vi } from "vitest";

// YPaseo fork: see YPASEO.md ("daemon status --json lists the capability flags").
const features = { agentMessageQueue: true, agentQueueResume: true };

vi.mock("../../utils/client.js", () => ({
  buildDaemonConnectionCommandError: vi.fn(),
  defaultConnectTimeout: () => 1_500,
  connectToDaemon: vi.fn(async () => ({
    isConnected: true,
    getDaemonStatus: async () => ({ version: "1.2.3", pid: 42, providers: [] }),
    getLastServerInfoMessage: () => ({ serverId: "srv-1", version: "1.2.3", features }),
    close: async () => undefined,
  })),
}));

const { runStatusCommand } = await import("./status.js");

describe("daemon status", () => {
  test("--json carries the capability flags; the human output leaves them out", async () => {
    const result = await runStatusCommand(
      { daemonTarget: { kind: "endpoint", host: "127.0.0.1:7777" } } as never,
      {} as never,
    );
    expect(result.data).toMatchObject({
      serverId: "srv-1",
      connectedDaemon: "reachable",
      features,
    });
    const human = result.schema.renderHuman();
    expect(human).toContain("serverId: srv-1");
    expect(human).not.toContain("features");
    expect(human).not.toContain("agentMessageQueue");
  });
});
