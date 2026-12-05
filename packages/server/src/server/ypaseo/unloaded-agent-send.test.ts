import { describe, expect, it, vi } from "vitest";
import {
  beforeLoadBehavior,
  describeUnloadedSendFailure,
  loadAfterAnswer,
  sendsBeforeLoad,
} from "./unloaded-agent-send.js";

describe("sendsBeforeLoad", () => {
  it("takes a person's send to an unloaded agent, or a retry the queue holds", () => {
    expect(sendsBeforeLoad({ fromAgent: false, loaded: false, alreadyQueued: false })).toBe(true);
    expect(sendsBeforeLoad({ fromAgent: false, loaded: true, alreadyQueued: true })).toBe(true);
    expect(sendsBeforeLoad({ fromAgent: false, loaded: true, alreadyQueued: false })).toBe(false);
  });

  it("leaves an agent's send to upstream, which already answers before the load", () => {
    expect(sendsBeforeLoad({ fromAgent: true, loaded: false, alreadyQueued: false })).toBe(false);
  });
});

describe("beforeLoadBehavior", () => {
  it("keeps a steer, makes anything else but queue an interrupt", () => {
    expect(beforeLoadBehavior(true, "steer")).toBe("steer");
    expect(beforeLoadBehavior(true, "interrupt")).toBe("interrupt");
    expect(beforeLoadBehavior(true, undefined)).toBe("interrupt");
    expect(beforeLoadBehavior(true, "queue")).toBeUndefined();
    expect(beforeLoadBehavior(false, "steer")).toBeUndefined();
  });
});

describe("loadAfterAnswer", () => {
  it("reports a failed load on the agent with the message and the reason", async () => {
    const report = vi.fn(async () => undefined);
    loadAfterAnswer({
      agentId: "agent-1",
      text: "please run the migration",
      load: async () => {
        throw new Error("provider session is gone");
      },
      report,
      logger: { error: vi.fn() } as never,
    });
    await vi.waitFor(() =>
      expect(report).toHaveBeenCalledWith(
        "agent-1",
        describeUnloadedSendFailure(
          "please run the migration",
          new Error("provider session is gone"),
        ),
      ),
    );
    expect(report.mock.calls[0]![1]).toContain("provider session is gone");
    expect(report.mock.calls[0]![1]).toContain("please run the migration");
  });

  it("reports nothing when the load succeeds", async () => {
    const report = vi.fn(async () => undefined);
    const loaded = Promise.withResolvers<void>();
    loadAfterAnswer({
      agentId: "agent-1",
      text: "hello",
      load: async () => loaded.resolve(),
      report,
      logger: { error: vi.fn() } as never,
    });
    await loaded.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(report).not.toHaveBeenCalled();
  });
});
