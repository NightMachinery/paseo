import { describe, expect, it } from "vitest";
import { WORKSPACE_CONTRIBUTION_COMMANDS } from "./palette.web";
import { getEvilRuntime } from "./runtime.web";

describe("M-x's stock entries", () => {
  it("maps the workspace's command-center entries only to registered commands", () => {
    const { registry } = getEvilRuntime();
    const unknown = Object.values(WORKSPACE_CONTRIBUTION_COMMANDS).filter(
      (command) => registry.get(command) === null,
    );
    expect(unknown).toEqual([]);
  });
});
