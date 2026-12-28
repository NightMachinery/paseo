import { describe, expect, it } from "vitest";
import { ScheduleCreateRequestSchema, ScheduleUpdateRequestSchema } from "./rpc-schemas.js";

describe("schedule RPC schemas", () => {
  // YPaseo fork: see YPASEO.md
  it("preserves noTools fields and explicit clears and rejects commands for agent targets", () => {
    const fields = {
      noTools: true,
      before: { argv: ["echo", ""] },
      after: { argv: ["cat"], timeoutSeconds: 2 },
      answerSchema: { type: "object" },
    };
    const base = {
      type: "schedule/create",
      requestId: "req",
      prompt: "p",
      cadence: { type: "every", everyMs: 60000 },
    };
    const request = {
      ...base,
      target: { type: "new-agent", config: { provider: "claude", cwd: ".", ...fields } },
    };
    expect(ScheduleCreateRequestSchema.parse(request)).toEqual(request);
    for (const type of ["self", "agent"])
      for (const extra of [{ config: fields }, fields]) {
        expect(
          ScheduleCreateRequestSchema.safeParse({
            ...base,
            target: { type, agentId: "00000000-0000-0000-0000-000000000323", ...extra },
          }).success,
        ).toBe(false);
      }
    for (const newAgentConfig of [
      fields,
      { noTools: null, before: null, after: null, answerSchema: null },
      {},
    ]) {
      const update = {
        type: "schedule/update",
        requestId: "req",
        scheduleId: "id",
        newAgentConfig,
      };
      expect(ScheduleUpdateRequestSchema.parse(update)).toEqual(update);
    }
  });

  it("round-trips new-agent run options on create requests", () => {
    expect(
      ScheduleCreateRequestSchema.parse({
        type: "schedule/create",
        requestId: "request-1",
        prompt: "Run the task",
        cadence: { type: "every", everyMs: 60_000 },
        target: {
          type: "new-agent",
          config: {
            provider: "claude",
            cwd: "/tmp/project",
            thinkingOptionId: "think-hard",
            archiveOnFinish: false,
            isolation: "worktree",
          },
        },
      }),
    ).toEqual({
      type: "schedule/create",
      requestId: "request-1",
      prompt: "Run the task",
      cadence: { type: "every", everyMs: 60_000 },
      target: {
        type: "new-agent",
        config: {
          provider: "claude",
          cwd: "/tmp/project",
          thinkingOptionId: "think-hard",
          archiveOnFinish: false,
          isolation: "worktree",
        },
      },
    });
  });

  it("round-trips new-agent run options on update requests", () => {
    expect(
      ScheduleUpdateRequestSchema.parse({
        type: "schedule/update",
        requestId: "request-1",
        scheduleId: "schedule-1",
        newAgentConfig: {
          thinkingOptionId: "think-hard",
          archiveOnFinish: false,
          isolation: "worktree",
        },
      }),
    ).toEqual({
      type: "schedule/update",
      requestId: "request-1",
      scheduleId: "schedule-1",
      newAgentConfig: {
        thinkingOptionId: "think-hard",
        archiveOnFinish: false,
        isolation: "worktree",
      },
    });
  });
});
