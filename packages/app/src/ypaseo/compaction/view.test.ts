import { describe, expect, it } from "vitest";
import { COMPACT_AT_LABEL, WORKSPACE_COMPACTION_KEY } from "@getpaseo/protocol/ypaseo/compaction";
import {
  chatCompaction,
  compactAtNotice,
  compactAtSummary,
  compactionProgram,
  tokensText,
  workspaceHelp,
} from "./view";

const workspaceMetadata = {
  [WORKSPACE_COMPACTION_KEY]: { compactAt: 250_000, programs: { codex: { compactAt: "none" } } },
};

describe("compaction sheets", () => {
  it("knows the program behind a provider, and none this client does not know", () => {
    const programs = { claude: "claude", "claude-work": "claude", later: "something-new" };
    expect(compactionProgram(programs, "claude-work")).toBe("claude");
    expect(compactionProgram(programs, "later")).toBeUndefined();
    expect(compactionProgram(programs, "gemini")).toBeUndefined();
    expect(compactionProgram(undefined, "claude")).toBeUndefined();
  });

  it("says the number and where it comes from", () => {
    const base = { workspaceMetadata, program: "claude" as const, chat: null };
    expect(compactAtSummary({ ...base, labels: {} })).toBe("Compacts at 250k, from the workspace.");
    expect(compactAtSummary({ ...base, labels: { [COMPACT_AT_LABEL]: "120000" } })).toBe(
      "Compacts at 120k, set for this agent.",
    );
    const own = { ...base, program: "codex" as const, labels: {} };
    expect(compactAtSummary(own)).toBe("Codex's own settings decide when it compacts.");
    expect(compactAtSummary({ ...own, chat: { own: 450_000, waiting: false } })).toBe(
      "Compacts at 450k, from Codex's own settings.",
    );
  });

  it("says when a change has not reached the chat yet", () => {
    const base = { labels: {}, workspaceMetadata, program: "claude" as const };
    expect(compactAtNotice({ ...base, chat: null })).toBe("");
    expect(compactAtNotice({ ...base, chat: { limit: 250_000, waiting: false } })).toBe("");
    expect(compactAtNotice({ ...base, chat: { waiting: false } })).toBe(
      "Applies with its next message.",
    );
    expect(compactAtNotice({ ...base, chat: { limit: 100_000, waiting: true } })).toContain(
      "background work",
    );
  });

  it("says what following the workspace means", () => {
    expect(workspaceHelp("compactAt", workspaceMetadata, "claude")).toBe("250k there.");
    expect(workspaceHelp("compactAt", workspaceMetadata, "codex")).toContain("Codex's own");
    expect(workspaceHelp("afterReply", workspaceMetadata, "claude")).toBe("Off there.");
  });

  it("reads only what it knows from the host", () => {
    expect(chatCompaction({ compaction: { program: "claude", limit: 5, own: "x" } })).toEqual({
      limit: 5,
      waiting: false,
    });
    expect(chatCompaction({})).toBeNull();
    expect(chatCompaction(undefined)).toBeNull();
  });

  it("writes a number so that saving it again changes nothing", () => {
    expect(tokensText(250_000)).toBe("250k");
    expect(tokensText(1_250_000)).toBe("1.25m");
    expect(tokensText(1_234_000)).toBe("1234000");
    expect(tokensText(123_456)).toBe("123456");
  });
});
