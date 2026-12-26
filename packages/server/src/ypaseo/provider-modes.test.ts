import { expect, test } from "vitest";
import type { AgentClient, AgentSession } from "../server/agent/agent-sdk-types.js";
import { CodexConfiguredPermissions } from "./codex-config-mode.js";
import { OfferedModes } from "./provider-modes.js";

const MODES = ["auto", "auto-review", "full-access"].map((id) => ({ id, label: id }));

/** A provider whose sessions remember their mode. */
function provider(ids: string[], base = "codex") {
  const session = (first?: string) => {
    let mode = first;
    return {
      setMode: async (next: string) => void (mode = next),
      getCurrentMode: async () => mode ?? null,
      getAvailableModes: async () => MODES,
    } as unknown as AgentSession;
  };
  const client = {
    createSession: async (config: { modeId?: string }) => session(config.modeId),
    resumeSession: async (_handle: unknown, overrides?: { modeId?: string }) =>
      session(overrides?.modeId),
    fetchCatalog: async () => ({ models: [], modes: MODES, defaultModeId: "auto-review" }),
    resolveDefaultModeId: async () => "auto-review",
  } as unknown as AgentClient;
  return new OfferedModes("codex", ids, base, "auto-review").restrict(client);
}
const config = { provider: "codex", cwd: "/" };
const saved = (modeId: string) => ({ provider: "codex", sessionId: "s", metadata: { modeId } });

test("only the listed modes are offered, in the setting's order", async () => {
  const catalog = await provider(["config", "auto"]).fetchCatalog({ scope: "global" } as never);
  expect(catalog.modes.map(({ id }) => id)).toEqual(["config", "auto"]);
  expect(catalog.defaultModeId).toBe("config");
  const own = await provider(["auto", "auto-review"]).fetchCatalog({ scope: "global" } as never);
  expect(own.defaultModeId).toBe("auto-review");
  const other = await provider(["config"], "claude").fetchCatalog({ scope: "global" } as never);
  expect(other.modes).toEqual([]);
});

test("a session without a mode gets the default, and another mode is refused", async () => {
  const client = provider(["config"]);
  const session = await client.createSession(config);
  expect(await session.getCurrentMode()).toBe("config");
  expect((await session.getAvailableModes()).map(({ id }) => id)).toEqual(["config"]);
  await expect(session.setMode("full-access")).rejects.toThrow(
    'does not offer the mode "full-access"',
  );
  expect(await session.getCurrentMode()).toBe("config");
  await expect(client.createSession({ ...config, modeId: "auto" })).rejects.toThrow(
    "It offers: config",
  );
  expect(await client.resolveDefaultModeId!({ config })).toBe("config");
});

test("a chat from before the setting goes on in an offered mode", async () => {
  const client = provider(["config", "auto"]);
  const modeAfter = async (modeId: string, override?: string) =>
    await (
      await client.resumeSession(saved(modeId), override ? { modeId: override } : undefined)
    ).getCurrentMode();
  expect(await modeAfter("full-access")).toBe("config");
  expect(await modeAfter("auto")).toBe("auto");
  expect(await modeAfter("auto", "full-access")).toBe("config");
});

function codex(settings: Record<string, unknown>) {
  const requests: { method: string; params: unknown }[] = [];
  const request = async (method: string, params?: unknown) => {
    requests.push({ method, params });
    return method === "thread/start" ? { thread: { id: "look" }, ...settings } : {};
  };
  return { requests, request };
}
const FOLDER = {
  approvalPolicy: "never",
  approvalsReviewer: "user",
  sandbox: { type: "workspaceWrite" },
  activePermissionProfile: { id: "folder" },
};
const FULL = { ...FOLDER, sandbox: { type: "dangerFullAccess" }, activePermissionProfile: null };

test("a thread under another sandbox goes back to the configured profile", async () => {
  const client = codex(FOLDER);
  const permissions = new CodexConfiguredPermissions();
  await permissions.restore(client, { threadId: "chat", cwd: "/x", current: FULL });
  expect(client.requests).toEqual([
    { method: "thread/start", params: { cwd: "/x", ephemeral: true } },
    { method: "thread/unsubscribe", params: { threadId: "look" } },
    {
      method: "thread/settings/update",
      params: {
        threadId: "chat",
        approvalPolicy: "never",
        approvalsReviewer: "user",
        permissions: "folder",
      },
    },
  ]);
  expect(permissions.isAboutLook({ thread: { id: "look", ephemeral: true } })).toBe(true);
  expect(permissions.isAboutLook({ threadId: "look" })).toBe(true);
  expect(permissions.isAboutLook({ threadId: "chat" })).toBe(false);
});

test("settings without a profile are restored as a sandbox", async () => {
  const client = codex(FULL);
  await new CodexConfiguredPermissions().restore(client, { threadId: "chat", cwd: null });
  expect(client.requests.at(-1)?.params).toMatchObject({ sandboxPolicy: FULL.sandbox });
});

test("a thread that is right is left alone, and an unclear answer is an error", async () => {
  const client = codex(FOLDER);
  const thread = { threadId: "chat", cwd: null, current: { ...FOLDER } };
  await new CodexConfiguredPermissions().restore(client, thread);
  expect(client.requests.map(({ method }) => method)).not.toContain("thread/settings/update");
  await expect(new CodexConfiguredPermissions().restore(codex({}), thread)).rejects.toThrow(
    "did not say which permissions",
  );
});
