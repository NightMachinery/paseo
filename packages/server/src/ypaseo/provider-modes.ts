// YPaseo fork: see YPASEO.md (provider modes). `agents.providers.<id>.modes` in config.json: the only
// modes this host offers for a provider, and the only ones it runs.
import type { AgentProviderDefinition } from "@getpaseo/protocol/provider-manifest";
import type {
  AgentClient,
  AgentMode,
  AgentSession,
  ProviderCatalog,
} from "../server/agent/agent-sdk-types.js";
import { CODEX_CONFIG_MODE } from "./codex-config-mode.js";

/** Modes that a provider has, but offers only when the setting names them. */
const UNLISTED: Record<string, AgentMode[]> = { codex: [CODEX_CONFIG_MODE] };

export class OfferedModes {
  private readonly unlisted: AgentMode[];

  constructor(
    private readonly provider: string,
    /** Never empty. */
    private readonly ids: readonly string[],
    baseProvider: string,
    private readonly preferredId: string | null,
  ) {
    this.unlisted = UNLISTED[baseProvider] ?? [];
  }

  /** The provider's own default if it is offered, else the first of the setting. */
  defaultId(own: string | null | undefined = this.preferredId): string {
    return own && this.ids.includes(own) ? own : this.ids[0]!;
  }

  pick<Mode extends AgentMode>(modes: readonly Mode[]): (Mode | AgentMode)[] {
    const known = [...modes, ...this.unlisted];
    return this.ids.flatMap((id) => known.find((mode) => mode.id === id) ?? []);
  }

  /** For a new session: the asked mode, or the default when none is asked. */
  check(modeId: string | undefined): string {
    if (modeId === undefined) return this.defaultId();
    if (this.ids.includes(modeId)) return modeId;
    throw new Error(
      `This host does not offer the mode "${modeId}" for ${this.provider}. It offers: ${this.ids.join(", ")}`,
    );
  }

  catalog(catalog: ProviderCatalog): ProviderCatalog {
    return {
      ...catalog,
      modes: this.pick(catalog.modes),
      defaultModeId: this.defaultId(catalog.defaultModeId),
    };
  }

  definition(definition: AgentProviderDefinition): AgentProviderDefinition {
    const { voice } = definition;
    return {
      ...definition,
      modes: this.pick(definition.modes) as AgentProviderDefinition["modes"],
      defaultModeId: this.defaultId(),
      ...(voice ? { voice: { ...voice, defaultModeId: this.defaultId(voice.defaultModeId) } } : {}),
    };
  }

  private session(session: AgentSession): AgentSession {
    const { setMode, getAvailableModes, preparePromptModeChange } = session;
    session.getAvailableModes = async () => this.pick(await getAvailableModes());
    session.setMode = async (modeId) => await setMode(this.check(modeId));
    if (preparePromptModeChange) {
      session.preparePromptModeChange = (modeId) => preparePromptModeChange(this.check(modeId));
    }
    return session;
  }

  /** Changes the registry's own client object, which other maps know by identity. */
  restrict(client: AgentClient): AgentClient {
    const { createSession, resumeSession, importSession, fetchCatalog, resolveDefaultModeId } =
      client;
    client.createSession = async (config, ...rest) =>
      this.session(await createSession({ ...config, modeId: this.check(config.modeId) }, ...rest));
    // A chat from before the setting goes on in a mode that is offered now.
    client.resumeSession = async (handle, overrides, ...rest) => {
      const saved = overrides?.modeId ?? handle.metadata?.modeId;
      const modeId = this.defaultId(typeof saved === "string" ? saved : undefined);
      return this.session(await resumeSession(handle, { ...overrides, modeId }, ...rest));
    };
    if (importSession) {
      client.importSession = async (input, context) => {
        const config = { ...context.config, modeId: this.defaultId(context.config.modeId) };
        const imported = await importSession(input, { ...context, config });
        return { ...imported, session: this.session(imported.session) };
      };
    }
    client.fetchCatalog = async (...input) => this.catalog(await fetchCatalog(...input));
    if (resolveDefaultModeId) {
      client.resolveDefaultModeId = async (input) =>
        this.defaultId(await resolveDefaultModeId(input));
    }
    return client;
  }
}
