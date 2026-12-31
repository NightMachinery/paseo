import { describe, expect, test } from "vitest";
import {
  COMPACT_AFTER_REPLY_LABEL,
  COMPACT_AT_LABEL,
  compactionLabels,
  compactionProblem,
  formatTokens,
  parseTokens,
  resolveCompaction,
  WORKSPACE_COMPACTION_KEY,
  workspaceCompactionPatch,
} from "./compaction.js";

const workspaceMetadata = {
  issues: ["kept"],
  [WORKSPACE_COMPACTION_KEY]: {
    compactAt: 250_000,
    afterReply: 150_000,
    programs: { codex: { compactAt: 400_000 } },
  },
};

describe("which number wins", () => {
  test("the agent, then its program in the workspace, then the workspace", () => {
    const at = (labels: Record<string, string>, program: "claude" | "codex") =>
      resolveCompaction("compactAt", { labels, workspaceMetadata, program });
    expect(at({}, "claude")).toEqual({ tokens: 250_000, source: "workspace" });
    expect(at({}, "codex")).toEqual({ tokens: 400_000, source: "workspace-program" });
    expect(at({ [COMPACT_AT_LABEL]: "200000" }, "codex")).toEqual({
      tokens: 200_000,
      source: "agent",
    });
  });

  test("none stops a wider number, default lets it through", () => {
    const after = (value: string) =>
      resolveCompaction("afterReply", {
        labels: { [COMPACT_AFTER_REPLY_LABEL]: value },
        workspaceMetadata,
        program: "codex",
      });
    expect(after("none")).toEqual({ source: "agent" });
    expect(after("default")).toEqual({ tokens: 150_000, source: "workspace" });
    expect(after("lots")).toEqual({ tokens: 150_000, source: "workspace" });
  });

  test("says nothing when no level does, and survives metadata of another shape", () => {
    for (const metadata of [undefined, null, {}, { [WORKSPACE_COMPACTION_KEY]: ["x"] }])
      expect(
        resolveCompaction("compactAt", {
          labels: undefined,
          workspaceMetadata: metadata,
          program: "claude",
        }),
      ).toEqual({});
  });

  test("a workspace number below what Claude takes becomes Claude's smallest", () => {
    const low = { [WORKSPACE_COMPACTION_KEY]: { compactAt: 40_000 } };
    const at = (program: "claude" | "codex") =>
      resolveCompaction("compactAt", { labels: {}, workspaceMetadata: low, program }).tokens;
    expect(at("claude")).toBe(67_000);
    expect(at("codex")).toBe(40_000);
  });
});

describe("changing a workspace", () => {
  test("changes one program and keeps the rest", () => {
    expect(workspaceCompactionPatch(workspaceMetadata, { compactAt: "default" }, "codex")).toEqual({
      [WORKSPACE_COMPACTION_KEY]: { compactAt: 250_000, afterReply: 150_000 },
    });
    expect(workspaceCompactionPatch(workspaceMetadata, { afterReply: "none" })).toEqual({
      [WORKSPACE_COMPACTION_KEY]: {
        compactAt: 250_000,
        afterReply: "none",
        programs: { codex: { compactAt: 400_000 } },
      },
    });
  });

  test("removes the key when nothing is left", () => {
    const only = { [WORKSPACE_COMPACTION_KEY]: { compactAt: 250_000 } };
    expect(workspaceCompactionPatch(only, { compactAt: "default" })).toEqual({
      [WORKSPACE_COMPACTION_KEY]: null,
    });
  });
});

test("labels hold only what was chosen", () => {
  expect(compactionLabels({ compactAt: 200_000 })).toEqual({ [COMPACT_AT_LABEL]: "200000" });
  expect(compactionLabels({ afterReply: "none" })).toEqual({ [COMPACT_AFTER_REPLY_LABEL]: "none" });
});

test.each([
  ["250k", 250_000],
  ["1.2m", 1_200_000],
  ["250000", 250_000],
  ["250,000", 250_000],
  ["250 000", 250_000],
  ["1,5M", 1_500_000],
  ["", null],
  ["-5k", null],
  ["many", null],
])("reads %j as tokens", (text, tokens) => expect(parseTokens(text)).toBe(tokens));

test("shows tokens and names the program a number is too small for", () => {
  expect([367_000, 1_200_000, 950].map(formatTokens)).toEqual(["367k", "1.2m", "950"]);
  expect(compactionProblem("compactAt", 50_000, "claude")).toBe(
    "Claude cannot compact below 67k tokens.",
  );
  expect(compactionProblem("compactAt", 50_000, "codex")).toBeNull();
  expect(compactionProblem("afterReply", 1000)).toBe("Use at least 30k tokens.");
});
