import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  AgentCreateSessionOptions,
  AgentLaunchContext,
  AgentPersistenceHandle,
  AgentResumeSessionOptions,
  AgentSession,
  AgentSessionConfig,
} from "../agent/agent-sdk-types.js";
import type {
  ACPProviderModeWriteResult,
  ACPProviderModeWriterContext,
  SessionStateResponse,
} from "../agent/providers/acp-agent.js";
import { GenericACPAgentClient } from "../agent/providers/generic-acp-agent.js";

/**
 * "Full access" for the agy-acp provider (YPaseo fork, see YPASEO.md).
 *
 * agy has no mode that approves everything while keeping the paseo-agy-driver permission rules:
 * its Auto mode sends every sandbox bypass to agy's own reviewer, whatever the hook answers. So
 * this is a Paseo-side mode, modelled on Copilot's synthetic Allow All. Choosing it puts agy in
 * its `default` mode and writes a marker file named after the Paseo agent id; the driver's
 * permission hook, which sees PASEO_AGENT_ID, answers `auto_approve` for every call no rule
 * decides while the marker exists. Deny and ask rules, and agy's OS sandbox, are unchanged.
 *
 * The marker follows the mode the session reports: written when it becomes Full access, removed
 * when it becomes anything else, before switching away, and when the session closes.
 */

export const AGY_FULL_ACCESS_MODE_ID = "full-access";
const AGY_DEFAULT_MODE_ID = "default";
const FULL_ACCESS_LABEL = "Full access";
const FULL_ACCESS_DESCRIPTION =
  "Approve every call no permission rule decides. Deny and ask rules still apply; the sandbox stays on.";
/** Paseo agent ids are UUIDs; anything else must not name a file. */
const AGENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

type GenericACPAgentClientOptions = ConstructorParameters<typeof GenericACPAgentClient>[0];

/** The provider option that turns the mode on: an absolute directory for the markers. */
export function readAgyFullAccessMarkerDir(providerOptions: unknown): string | null {
  if (!providerOptions || typeof providerOptions !== "object") return null;
  const dir = (providerOptions as Record<string, unknown>).fullAccessMarkerDir;
  return typeof dir === "string" && path.isAbsolute(dir) ? dir : null;
}

/** A client with Full access when the provider config names a marker directory, else null. */
export function createAgyFullAccessClient(
  options: GenericACPAgentClientOptions,
  providerOptions: unknown,
): GenericACPAgentClient | null {
  const markerDir = readAgyFullAccessMarkerDir(providerOptions);
  return markerDir ? new AgyFullAccessACPAgentClient({ ...options, markerDir }) : null;
}

export function agyFullAccessMarkerPath(markerDir: string, agentId: string): string | null {
  return AGENT_ID_PATTERN.test(agentId) ? path.join(markerDir, agentId) : null;
}

async function writeMarker(markerDir: string, agentId: string, modeId: string | null) {
  const marker = agyFullAccessMarkerPath(markerDir, agentId);
  if (!marker) return;
  if (modeId === AGY_FULL_ACCESS_MODE_ID) {
    await mkdir(markerDir, { recursive: true, mode: 0o700 });
    await writeFile(marker, JSON.stringify({ agentId, since: new Date().toISOString() }) + "\n", {
      mode: 0o600,
    });
  } else {
    await rm(marker, { force: true });
  }
}

/** Marker writes, one queue per agent, so a write and a removal land in the order asked. */
export class AgyFullAccessMarkers {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly markerDir: string) {}

  /** Make the agent's marker match its mode; resolves once this and earlier syncs are done. */
  sync(agentId: string | undefined, modeId: string | null): Promise<void> {
    if (!agentId) return Promise.resolve();
    const previous = this.queues.get(agentId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => writeMarker(this.markerDir, agentId, modeId));
    this.queues.set(agentId, next);
    const forget = () => {
      if (this.queues.get(agentId) === next) this.queues.delete(agentId);
    };
    next.then(forget, forget);
    return next;
  }
}

/** Offer Full access beside agy's own modes when agy offers the `default` it maps to. */
export function transformAgyFullAccessSessionResponse(
  response: SessionStateResponse,
): SessionStateResponse {
  const modes = response.modes;
  if (!modes?.availableModes.some((mode) => mode.id === AGY_DEFAULT_MODE_ID)) return response;
  return {
    ...response,
    modes: {
      ...modes,
      availableModes: modes.availableModes
        .filter((mode) => mode.id !== AGY_FULL_ACCESS_MODE_ID)
        .concat({
          id: AGY_FULL_ACCESS_MODE_ID,
          name: FULL_ACCESS_LABEL,
          description: FULL_ACCESS_DESCRIPTION,
        }),
    },
  };
}

/** agy echoes `default` after each switch to it; in Full access that is still Full access. */
export function transformAgyFullAccessModeId(
  modeId: string,
  currentModeId?: string | null,
): string | null {
  return currentModeId === AGY_FULL_ACCESS_MODE_ID && modeId === AGY_DEFAULT_MODE_ID
    ? AGY_FULL_ACCESS_MODE_ID
    : modeId;
}

export function createAgyFullAccessModeWriter(
  markers: AgyFullAccessMarkers,
  agentIds: ReadonlyMap<string, string>,
): (context: ACPProviderModeWriterContext) => Promise<ACPProviderModeWriteResult> {
  return async (context) => {
    const agentId = agentIds.get(context.sessionId);
    if (context.requestedModeId !== AGY_FULL_ACCESS_MODE_ID) {
      if (context.currentModeId !== AGY_FULL_ACCESS_MODE_ID) return { handled: false };
      // Leave before agy changes mode, so no call runs in the new mode with the marker.
      await markers.sync(agentId, context.requestedModeId);
      // agy already runs in `default`; switching again would only echo it back.
      if (context.requestedModeId === AGY_DEFAULT_MODE_ID) {
        return { handled: true, currentModeId: AGY_DEFAULT_MODE_ID };
      }
      return { handled: false };
    }
    await context.connection.setSessionMode({
      sessionId: context.sessionId,
      modeId: AGY_DEFAULT_MODE_ID,
    });
    // Unknown only while the session is being created; the client syncs once it returns.
    await markers.sync(agentId, AGY_FULL_ACCESS_MODE_ID);
    return { handled: true, currentModeId: AGY_FULL_ACCESS_MODE_ID };
  };
}

class AgyFullAccessACPAgentClient extends GenericACPAgentClient {
  private readonly markers: AgyFullAccessMarkers;
  /** ACP session id to Paseo agent id, for the mode writer. */
  private readonly agentIds: Map<string, string>;

  constructor(options: GenericACPAgentClientOptions & { markerDir: string }) {
    const { markerDir, ...rest } = options;
    const agentIds = new Map<string, string>();
    const markers = new AgyFullAccessMarkers(markerDir);
    super({
      ...rest,
      modeHooks: {
        sessionResponseTransformer: transformAgyFullAccessSessionResponse,
        modeIdTransformer: transformAgyFullAccessModeId,
        providerModeWriter: createAgyFullAccessModeWriter(markers, agentIds),
      },
    });
    this.markers = markers;
    this.agentIds = agentIds;
  }

  override async createSession(
    config: AgentSessionConfig,
    launchContext?: AgentLaunchContext,
    options?: AgentCreateSessionOptions,
  ): Promise<AgentSession> {
    const session = await super.createSession(config, launchContext, options);
    return this.track(session, launchContext?.agentId);
  }

  override async resumeSession(
    handle: AgentPersistenceHandle,
    overrides?: Partial<AgentSessionConfig>,
    launchContext?: AgentLaunchContext,
    options?: AgentResumeSessionOptions,
  ): ReturnType<GenericACPAgentClient["resumeSession"]> {
    const session = await super.resumeSession(handle, overrides, launchContext, options);
    return this.track(session, launchContext?.agentId);
  }

  private async track<T extends AgentSession>(session: T, agentId: string | undefined): Promise<T> {
    const { markers, agentIds } = this;
    const sessionId = session.id;
    if (agentId && sessionId) agentIds.set(sessionId, agentId);
    // Startup and resume apply the stored mode before this point; a crash can leave a marker.
    await markers.sync(agentId, await session.getCurrentMode());
    const unsubscribe = session.subscribe((event) => {
      if (event.type !== "mode_changed") return;
      markers.sync(agentId, event.currentModeId).catch((error: unknown) => {
        this.logger.error({ err: error, agentId }, "agy Full access marker sync failed");
      });
    });
    const close = session.close.bind(session);
    session.close = async () => {
      unsubscribe();
      if (sessionId) agentIds.delete(sessionId);
      try {
        await markers.sync(agentId, null);
      } finally {
        await close();
      }
    };
    return session;
  }
}
