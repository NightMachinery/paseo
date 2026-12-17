import { afterEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session-store";
import { isAgentWaitingOnUnavailableHost } from "./offline-host";

const SERVER_ID = "srv";
const AGENT_ID = "agent";

afterEach(() => useSessionStore.getState().clearSession(SERVER_ID));

function session() {
  return useSessionStore.getState().sessions[SERVER_ID];
}

function restoredColdSession() {
  const store = useSessionStore.getState();
  store.initializeSession(SERVER_ID, null);
  store.markCachedDirectoryRestored(SERVER_ID);
  store.markCachedTimelineRestored(SERVER_ID, AGENT_ID);
}

describe("isAgentWaitingOnUnavailableHost", () => {
  it("waits on the host when it is not online and the read cache had nothing for the agent", () => {
    restoredColdSession();
    for (const connectionStatus of ["offline", "connecting", "error", "idle"] as const) {
      expect(
        isAgentWaitingOnUnavailableHost({
          connectionStatus,
          session: session(),
          agentId: AGENT_ID,
        }),
      ).toBe(true);
    }
  });

  it("leaves an online host to the normal loading path", () => {
    restoredColdSession();
    expect(
      isAgentWaitingOnUnavailableHost({
        connectionStatus: "online",
        session: session(),
        agentId: AGENT_ID,
      }),
    ).toBe(false);
  });

  it("keeps the loading state while the cached directory is still being read", () => {
    useSessionStore.getState().initializeSession(SERVER_ID, null);
    expect(
      isAgentWaitingOnUnavailableHost({
        connectionStatus: "offline",
        session: session(),
        agentId: AGENT_ID,
      }),
    ).toBe(false);
  });

  it("lets a cached transcript show", () => {
    restoredColdSession();
    useSessionStore
      .getState()
      .setAgentStreamTail(
        SERVER_ID,
        new Map([
          [
            AGENT_ID,
            [{ id: "m", kind: "assistant_message", text: "cached", timestamp: new Date() }],
          ],
        ]),
      );
    expect(
      isAgentWaitingOnUnavailableHost({
        connectionStatus: "offline",
        session: session(),
        agentId: AGENT_ID,
      }),
    ).toBe(false);
  });

  it("has nothing to decide without a session or an agent", () => {
    expect(
      isAgentWaitingOnUnavailableHost({
        connectionStatus: "offline",
        session: undefined,
        agentId: AGENT_ID,
      }),
    ).toBe(false);
    restoredColdSession();
    expect(
      isAgentWaitingOnUnavailableHost({
        connectionStatus: "offline",
        session: session(),
        agentId: undefined,
      }),
    ).toBe(false);
  });
});
