import { describe, expect, it } from "vitest";
import { effectiveFor, IDLE, step, type MachineEnv, type MachineState } from "../engine/machine";
import { getEvilRuntime } from "../engine/runtime.web";
import type { MapName } from "../keymap/keyfile";
import { agentContexts, permissionButtonFor, promptKindFor } from "./permission-prompt";

describe("the prompt an agent waits on", () => {
  const pending = [
    { agentId: "a1", request: { kind: "tool" } },
    { agentId: "a2", request: { kind: "question" } },
    { agentId: "a3", request: { kind: "plan" } },
    { agentId: "a3", request: { kind: "question" } },
  ];

  it("is a permission for a tool or plan request, a question for a question form", () => {
    expect(promptKindFor(pending, "a1")).toBe("permission");
    expect(promptKindFor(pending, "a2")).toBe("question");
    expect(promptKindFor(pending.slice(2, 3), "a3")).toBe("permission");
  });

  it("is the question when an agent has both", () => {
    expect(promptKindFor(pending, "a3")).toBe("question");
  });

  it("is none for another agent, no agent or no session", () => {
    expect(promptKindFor(pending, "a9")).toBeNull();
    expect(promptKindFor(pending, null)).toBeNull();
    expect(promptKindFor(null, "a1")).toBeNull();
  });
});

describe("the context stack of an agent tab", () => {
  it("puts the prompt's map above the agent map", () => {
    expect(agentContexts("permission")).toEqual(["permission", "agent"]);
    expect(agentContexts("question")).toEqual(["question", "agent"]);
    expect(agentContexts(null)).toEqual(["agent"]);
  });

  function feed(contexts: MapName[], strokes: string[]) {
    const { keymap } = getEvilRuntime();
    const env: MachineEnv = {
      mode: "normal",
      keymap,
      stack: ["chat", "normal"],
      contexts,
      need: () => null,
      isRepeatable: () => false,
    };
    let state: MachineState = IDLE;
    let last = null;
    for (const stroke of strokes) {
      const result = step(env, state, { stroke, repeat: false });
      state = result.state;
      last = result.effect;
    }
    return { last, map: effectiveFor(env) };
  }

  it("runs the permission keys after the localleader, and the agent's keys beneath them", () => {
    const contexts = agentContexts("permission");
    expect(feed(contexts, [",", "y"]).last).toEqual({
      kind: "run",
      command: "permission-allow",
      count: 1,
    });
    expect(feed(contexts, ["SPC", "m", "n"]).last).toMatchObject({ command: "permission-deny" });
    expect(feed(contexts, [",", "a"]).last).toMatchObject({ command: "permission-always" });
    expect(feed(contexts, [",", "s"]).last).toMatchObject({ command: "agent-stop" });
  });

  it("runs the question keys after the localleader", () => {
    const contexts = agentContexts("question");
    expect(feed(contexts, [",", "1"]).last).toMatchObject({ command: "question-option-1" });
    expect(feed(contexts, [",", "9"]).last).toMatchObject({ command: "question-option-9" });
    expect(feed(contexts, [",", "o"]).last).toMatchObject({ command: "question-answer" });
    expect(feed(contexts, [",", "y"]).last).toEqual({ kind: "report", text: ", y is undefined" });
  });

  it("has no permission keys without a pending prompt", () => {
    expect(feed(agentContexts(null), [",", "y"]).last).toEqual({
      kind: "report",
      text: ", y is undefined",
    });
  });
});

describe("which permission button a key presses", () => {
  const card = [
    { testId: "permission-request-deny", label: "Deny" },
    { testId: "permission-request-accept", label: "Allow" },
    { testId: "permission-request-action-allow-always", label: "Always allow" },
  ];

  it("maps allow, deny and always to the card's buttons", () => {
    expect(permissionButtonFor(card, "allow")?.testId).toBe("permission-request-accept");
    expect(permissionButtonFor(card, "deny")?.testId).toBe("permission-request-deny");
    expect(permissionButtonFor(card, "always")?.testId).toBe(
      "permission-request-action-allow-always",
    );
  });

  it("finds always by its id when the label is translated", () => {
    const buttons = [{ testId: "permission-request-action-allow_always", label: "Immer" }];
    expect(permissionButtonFor(buttons, "always")?.testId).toBe(
      "permission-request-action-allow_always",
    );
  });

  it("allows once through a provider's own action when there is no plain accept", () => {
    const buttons = [
      { testId: "permission-request-deny", label: "Deny" },
      { testId: "permission-request-action-always", label: "Allow always" },
      { testId: "permission-request-action-once", label: "Allow once" },
    ];
    expect(permissionButtonFor(buttons, "allow")?.testId).toBe("permission-request-action-once");
  });

  it("offers no always when the card has none", () => {
    expect(permissionButtonFor(card.slice(0, 2), "always")).toBeNull();
  });
});
