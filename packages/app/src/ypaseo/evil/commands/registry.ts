// YPaseo fork: see YPASEO.md. Evil's commands: one definition each, read by dispatch, which-key,
// M-x and the help views. Keys are bound to command ids in the keymap (keymap/default-keys.ts).

export interface EvilCommand {
  id: string;
  label: string;
  description: string;
  /** Other words M-x matches. */
  aliases: readonly string[];
  /** Whether the command can run here now. */
  when(): boolean;
  /** What it needs when `when` is false, completing "Needs …" ("an open workspace"). */
  need: string;
  /** Whether a count repeats it and a held key repeats it. */
  repeatable: boolean;
  /**
   * Whether a typed count is its argument rather than a repeat (`5gg` goes to your fifth prompt):
   * `run` gets the count, or 0 when none was typed, like Vim's v:count. It wins over `repeatable`
   * for the count; a held key still repeats a repeatable command.
   */
  takesCount: boolean;
  /** Whether M-x offers it. */
  palette: boolean;
  /**
   * When `when` is false, its key (typed alone) goes on to the focused element as if unbound,
   * instead of reporting the need: C-n in a text box moves the caret unless a picker is open.
   */
  passWhenUnavailable: boolean;
  /**
   * Whether its purpose is typing (`i`, a new agent): a text box it focuses, even in a new place,
   * enters Insert. Any other command keeps the mode (engine/keep-normal.web.ts).
   */
  typing: boolean;
  /**
   * Runs it count times (1 unless repeatable; the typed count or 0 if it takes one). False: it
   * found nothing to act on here.
   */
  run(count: number): boolean;
}

export interface EvilCommandDefinition {
  id: string;
  label: string;
  description?: string;
  aliases?: readonly string[];
  when?: () => boolean;
  need?: string;
  repeatable?: boolean;
  takesCount?: boolean;
  palette?: boolean;
  passWhenUnavailable?: boolean;
  typing?: boolean;
  run(count: number): boolean;
}

function always(): boolean {
  return true;
}

export function defineCommand(definition: EvilCommandDefinition): EvilCommand {
  return {
    id: definition.id,
    label: definition.label,
    description: definition.description ?? definition.label,
    aliases: definition.aliases ?? [],
    when: definition.when ?? always,
    need: definition.need ?? "",
    repeatable: definition.repeatable ?? false,
    takesCount: definition.takesCount ?? false,
    palette: definition.palette ?? true,
    passWhenUnavailable: definition.passWhenUnavailable ?? false,
    typing: definition.typing ?? false,
    run: definition.run,
  };
}

export class DuplicateCommandError extends Error {
  readonly id: string;
  constructor(id: string) {
    super(`evil command ${id} is defined twice`);
    this.name = "DuplicateCommandError";
    this.id = id;
  }
}

export interface CommandRegistry {
  get(id: string): EvilCommand | null;
  list(): readonly EvilCommand[];
  ids(): ReadonlySet<string>;
}

export function createCommandRegistry(
  definitions: readonly EvilCommandDefinition[],
): CommandRegistry {
  const byId = new Map<string, EvilCommand>();
  for (const definition of definitions) {
    if (byId.has(definition.id)) {
      throw new DuplicateCommandError(definition.id);
    }
    byId.set(definition.id, defineCommand(definition));
  }
  const commands = [...byId.values()];
  const ids = new Set(byId.keys());
  return {
    get: (id) => byId.get(id) ?? null,
    list: () => commands,
    ids: () => ids,
  };
}

/** The message a command reports when it cannot run here. */
export function unavailableMessage(command: EvilCommand): string {
  return command.need ? `Needs ${command.need}` : `${command.label}: not here`;
}

/** Whether a command can run now: null when it can, else the message to report. */
export function commandNeed(command: EvilCommand): string | null {
  return command.when() ? null : unavailableMessage(command);
}
