// YPaseo fork: see YPASEO.md (provider modes). The Codex mode that names no approval policy and no
// sandbox, so that Codex's own settings hold, a permission profile above all: Codex ignores the
// profile as soon as a client names a sandbox.
import type { AgentMode } from "../server/agent/agent-sdk-types.js";

export const CODEX_CONFIG_MODE: AgentMode = {
  id: "config",
  label: "As configured",
  description: "Approvals and sandbox come from Codex's own settings.",
  icon: "ShieldCheck",
  colorTier: "safe",
};

interface CodexRequests {
  request(method: string, params?: unknown): Promise<unknown>;
}

type Fields = Record<string, unknown>;

const asFields = (value: unknown): Fields =>
  typeof value === "object" && value !== null ? (value as Fields) : {};

/** What a thread runs under, from the response to thread/start or thread/resume. */
function permissionsOf(response: unknown): Fields {
  const { activePermissionProfile, approvalPolicy, approvalsReviewer, sandbox } =
    asFields(response);
  const profile = asFields(activePermissionProfile).id;
  return {
    approvalPolicy,
    approvalsReviewer,
    ...(profile ? { permissions: profile } : { sandboxPolicy: sandbox }),
  };
}

/**
 * Puts a thread back under Codex's own settings. Leaving the fields out is not enough: a thread
 * keeps what an earlier turn named, also when it is resumed or forked, and it keeps the name of
 * its profile when the settings name another one.
 */
export class CodexConfiguredPermissions {
  private readonly looks = new Set<string>();
  private isLooking = false;

  /** Whether a notification is about a thread that was only started to look at the settings. */
  isAboutLook(params: unknown): boolean {
    const { thread, threadId } = asFields(params);
    const { id = threadId, ephemeral } = asFields(thread);
    if (typeof id !== "string") return false;
    // It can come before the response that tells the thread's id.
    if (this.isLooking && ephemeral === true) this.looks.add(id);
    return this.looks.has(id);
  }

  /** `current` is the response that loaded the thread, if it is at hand. */
  async restore(
    client: CodexRequests,
    thread: { threadId: string; cwd: string | null; current?: unknown },
  ): Promise<void> {
    const wanted = await this.look(client, thread.cwd);
    if (thread.current !== undefined) {
      const current = permissionsOf(thread.current);
      if (JSON.stringify(current) === JSON.stringify(wanted)) return;
    }
    await client.request("thread/settings/update", { threadId: thread.threadId, ...wanted });
  }

  /** Codex tells what its settings come to in a folder only by starting a thread there. */
  private async look(client: CodexRequests, cwd: string | null): Promise<Fields> {
    this.isLooking = true;
    try {
      const response = await client.request("thread/start", { cwd, ephemeral: true });
      const threadId = asFields(asFields(response).thread).id;
      const permissions = permissionsOf(response);
      if (typeof threadId !== "string" || !permissions.approvalPolicy) {
        throw new Error("Codex did not say which permissions its settings give");
      }
      this.looks.add(threadId);
      await client.request("thread/unsubscribe", { threadId });
      return permissions;
    } finally {
      this.isLooking = false;
    }
  }
}
