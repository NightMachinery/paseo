import { describe, expect, test } from "vitest";

import { createAgentSendDefaultReader, resolveAgentSendBehavior } from "./send-default.js";

function reader() {
  const warnings: unknown[] = [];
  const read = createAgentSendDefaultReader(() => ({
    info: () => {},
    warn: (message: unknown) => warnings.push(message),
  }));
  return { read, warnings };
}

describe("agents.defaultSendBehavior", () => {
  test("unset reads as queue; each valid value reads as itself", () => {
    const { read, warnings } = reader();
    expect(read({})).toBe("queue");
    expect(read({ agents: {} })).toBe("queue");
    for (const value of ["queue", "steer", "interrupt"] as const) {
      expect(read({ agents: { defaultSendBehavior: value } })).toBe(value);
    }
    expect(warnings).toEqual([]);
  });

  test("a bad value reads as queue and warns once per distinct value", () => {
    const { read, warnings } = reader();
    expect(read({ agents: { defaultSendBehavior: "Steer" } })).toBe("queue");
    expect(read({ agents: { defaultSendBehavior: "Steer" } })).toBe("queue");
    expect(read({ agents: { defaultSendBehavior: 3 } })).toBe("queue");
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('got "Steer"');
    expect(warnings[1]).toContain("got 3");
  });
});

describe("resolveAgentSendBehavior", () => {
  test("an explicit behaviour wins over the setting", () => {
    expect(resolveAgentSendBehavior("queue", () => "steer")).toBe("queue");
    expect(resolveAgentSendBehavior("interrupt", () => "steer")).toBe("interrupt");
  });

  test("without one, the setting applies", () => {
    expect(resolveAgentSendBehavior(undefined, () => "steer")).toBe("steer");
    expect(resolveAgentSendBehavior(undefined, () => "interrupt")).toBe("interrupt");
  });

  test("the recipient overrides the daemon unless the sender specifies a behavior", () => {
    const labels = { "ypaseo.agent-send-behavior": "interrupt" };
    expect(resolveAgentSendBehavior("queue", () => "steer", labels)).toBe("queue");
    expect(resolveAgentSendBehavior(undefined, () => "steer", labels)).toBe("interrupt");
    for (const bad of ["default", "unknown", true]) {
      const invalid = { "ypaseo.agent-send-behavior": bad };
      expect(resolveAgentSendBehavior(undefined, () => "steer", invalid)).toBe("steer");
      expect(resolveAgentSendBehavior(undefined, undefined, invalid)).toBe("queue");
    }
  });

  test("without either, an agent's send queues", () => {
    expect(resolveAgentSendBehavior(undefined, undefined)).toBe("queue");
  });
});
