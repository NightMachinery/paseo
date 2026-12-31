// YPaseo fork: see YPASEO.md (compaction limits). What a session offers so that its chat compacts
// at a number of Paseo's.
import {
  CLAUDE_COMPACTION_RESERVE,
  type CompactionProgram,
} from "@getpaseo/protocol/ypaseo/compaction";
import { CLAUDE_WINDOW_ENV, MAX_CLAUDE_WINDOW } from "./claude-window.js";

export interface SessionCompaction {
  readonly program: CompactionProgram;
  /** Where Paseo makes this chat compact, in tokens. Undefined leaves it to the program. */
  readonly limit: number | undefined;
  /** Where the program's own settings make it compact, as far as they say. */
  readonly own: number | undefined;
  /**
   * Counts from the turn that starts next. The program has to reopen the chat for it, so call this
   * only between turns and with no background work. False: the chat keeps its earlier limit.
   */
  setLimit(tokens: number | undefined): Promise<boolean>;
}

/** Claude Code takes the number only when its process starts. */
export class ClaudeCompaction implements SessionCompaction {
  readonly program = "claude";
  limit: number | undefined;
  own: number | undefined;

  constructor(
    private readonly deps: {
      /** The window of Claude Code's own settings, which can change between turns. */
      ownWindow(): Promise<number | undefined>;
      /** A running process is replaced before the next turn. */
      restart(): void;
    },
  ) {}

  async setLimit(tokens: number | undefined): Promise<boolean> {
    const window = await this.deps.ownWindow();
    this.own = window === undefined ? undefined : window - CLAUDE_COMPACTION_RESERVE;
    if (tokens === this.limit) return true;
    this.limit = tokens;
    this.deps.restart();
    return true;
  }

  private get window(): number | undefined {
    return this.limit === undefined
      ? undefined
      : Math.min(this.limit + CLAUDE_COMPACTION_RESERVE, MAX_CLAUDE_WINDOW);
  }

  settings(): { autoCompactWindow?: number } {
    return this.window === undefined ? {} : { autoCompactWindow: this.window };
  }

  /** The variable outranks every setting, so a set one gets the number too. */
  environment<Env extends Record<string, string | undefined>>(env: Env): Env {
    return this.window === undefined || env[CLAUDE_WINDOW_ENV] === undefined
      ? env
      : { ...env, [CLAUDE_WINDOW_ENV]: String(this.window) };
  }
}
