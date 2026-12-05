import { describe, expect, it, vi } from "vitest";
import {
  beforeLoadBehavior,
  describeHeldMessages,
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

describe("describeHeldMessages", () => {
  it("previews the message, gives the reason and names the ways to release it", () => {
    const text = describeHeldMessages(
      [{ text: "please run the migration" }],
      new Error("provider session is gone"),
    );
    expect(text).toContain("held in the agent's queue");
    expect(text).toContain('"please run the migration"');
    expect(text).toContain("provider session is gone");
    expect(text).toContain("paseo agent queue resume");
    expect(text).toContain("Send now");
  });

  it("cuts a long message to 80 characters and counts the others", () => {
    const text = describeHeldMessages(
      [{ text: "x".repeat(100) }, { text: "second" }],
      new Error("no provider"),
    );
    expect(text).toContain(`"${"x".repeat(80)}…" and 1 more`);
    expect(text).not.toContain("second");
  });
});

describe("loadAfterAnswer", () => {
  it("only logs a failed load: the queue reports the held message", async () => {
    const logger = { warn: vi.fn() };
    loadAfterAnswer({
      agentId: "agent-1",
      load: async () => {
        throw new Error("provider session is gone");
      },
      logger: logger as never,
    });
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledTimes(1));
  });
});
