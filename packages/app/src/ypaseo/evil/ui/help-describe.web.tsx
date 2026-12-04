// YPaseo fork: see YPASEO.md. The describe cards: `SPC h k` reads one key sequence (KEY? on the
// status line) and names what it runs here, from which map, and where else the chord is bound;
// `SPC h f` shows one command's keys and where each works, whether it applies here (or what it
// needs), its aliases, and for a `:keyless` command why it has no key.
import {
  chordElsewhere,
  commandKeys,
  describeKeyStep,
  HELP_TEXT,
  keylessReason,
  mapPlace,
  type HelpPlace,
} from "../commands/help";
import { commandNeed, type EvilCommand } from "../commands/registry";
import { describeCommandOfKey } from "../engine/help.web";
import { getEvilRuntime } from "../engine/runtime.web";
import type { Keymap } from "../keymap/effective";
import type { MapName } from "../keymap/keyfile";
import { useKeymapInForce } from "./keymap-in-force.web";
import { HelpShell, type KeyHintData } from "./help-shell.web";
import { Chord } from "./keycaps.web";

const DESCRIBE_TEXT = {
  close: "close",
  runs: "runs",
  from: "Bound",
  otherKeys: "Other keys for it",
  elsewhere: "The same keys elsewhere",
  keys: "Keys",
  aliases: "Also matched in M-x as",
  more: "Describe this command",
  waiting: "Waiting for keys…",
  commandSubtitle: "Its keys, where each works, and what it needs",
} as const;

const READING_HINTS: readonly KeyHintData[] = [{ keys: ["ESC"], text: DESCRIBE_TEXT.close }];
const CARD_HINTS: readonly KeyHintData[] = [{ keys: ["q", "ESC"], text: DESCRIBE_TEXT.close }];

function KeyPlaceList({ entries }: { entries: readonly { keys: string; map: MapName }[] }) {
  return (
    <div className="ev-desc-list">
      {entries.map((entry) => (
        <div className="ev-desc-list-row" key={`${entry.map}:${entry.keys}`}>
          <Chord keys={entry.keys} />
          <span className="ev-desc-where">{mapPlace(entry.map)}</span>
        </div>
      ))}
    </div>
  );
}

function StatusPill({ need }: { need: string | null }) {
  return (
    <span className="ev-desc-pill" data-ok={need === null ? "true" : "false"}>
      {need === null ? HELP_TEXT.available : `${HELP_TEXT.unavailable}: ${need}`}
    </span>
  );
}

/** The command's description, left out when it only repeats the label shown above it. */
function Description({ command }: { command: EvilCommand | null }) {
  if (!command || command.description === command.label) {
    return null;
  }
  return <p className="ev-desc-text">{command.description}</p>;
}

function CommandName({ command }: { command: string }) {
  const found = getEvilRuntime().registry.get(command);
  return (
    <div className="ev-desc-name">
      <span className="ev-desc-label" data-testid="ypaseo-evil-describe-label">
        {found?.label ?? command}
      </span>
      <span className="ev-pal-id">:{command}</span>
    </div>
  );
}

function KeyResult(props: {
  keymap: Keymap;
  place: HelpPlace;
  normal: boolean;
  strokes: readonly string[];
}) {
  const { keymap, place, normal, strokes } = props;
  const step = describeKeyStep({ keymap, place, normal, seq: strokes });
  const keys = strokes.join(" ");
  if (step.kind === "unbound") {
    const elsewhere = chordElsewhere(keymap, keys, null);
    return (
      <>
        <p className="ev-desc-text" data-testid="ypaseo-evil-describe-unbound">
          {step.reason}
        </p>
        {elsewhere.length > 0 ? (
          <div className="ev-desc-section">
            <span className="ev-desc-heading">{DESCRIBE_TEXT.elsewhere}</span>
            <KeyPlaceList entries={elsewhere} />
          </div>
        ) : null}
      </>
    );
  }
  if (step.kind === "more") {
    return <p className="ev-desc-muted">{DESCRIBE_TEXT.waiting}</p>;
  }
  const { binding } = step;
  const command = getEvilRuntime().registry.get(binding.command);
  const need = command ? commandNeed(command) : null;
  const others = commandKeys(keymap, binding.command).filter((entry) => entry.keys !== keys);
  const elsewhere = chordElsewhere(keymap, keys, binding.map).filter(
    (entry) => entry.command !== binding.command,
  );
  return (
    <>
      <CommandName command={binding.command} />
      <Description command={command ?? null} />
      <div className="ev-desc-status">
        <StatusPill need={need} />
        <span className="ev-desc-where" data-testid="ypaseo-evil-describe-map">
          {DESCRIBE_TEXT.from} {mapPlace(binding.map)} (:{binding.map})
        </span>
      </div>
      {others.length > 0 ? (
        <div className="ev-desc-section">
          <span className="ev-desc-heading">{DESCRIBE_TEXT.otherKeys}</span>
          <KeyPlaceList entries={others} />
        </div>
      ) : null}
      {elsewhere.length > 0 ? (
        <div className="ev-desc-section">
          <span className="ev-desc-heading">{DESCRIBE_TEXT.elsewhere}</span>
          <KeyPlaceList entries={elsewhere} />
        </div>
      ) : null}
      <button type="button" className="ev-desc-action" onClick={describeCommandOfKey}>
        <Chord keys="RET" /> {DESCRIBE_TEXT.more}
      </button>
    </>
  );
}

export function EvilDescribeKey(props: {
  strokes: readonly string[];
  done: boolean;
  place: HelpPlace;
  normal: boolean;
}) {
  const { strokes, done, place, normal } = props;
  const keymap = useKeymapInForce();
  return (
    <HelpShell
      title={HELP_TEXT.describeKeyTitle}
      subtitle={HELP_TEXT.describeKeyPrompt}
      size="narrow"
      placement="top"
      testId="ypaseo-evil-describe-key"
      hints={done ? CARD_HINTS : READING_HINTS}
      filter={null}
      footer={null}
    >
      <div className="ev-desc">
        <div className="ev-desc-chord" data-testid="ypaseo-evil-describe-chord">
          {strokes.length > 0 ? <Chord keys={strokes.join(" ")} /> : null}
          {done ? null : <span className="ev-desc-muted"> {DESCRIBE_TEXT.waiting}</span>}
        </div>
        {done ? (
          <KeyResult keymap={keymap} place={place} normal={normal} strokes={strokes} />
        ) : null}
      </div>
    </HelpShell>
  );
}

function CommandKeys({ keymap, command }: { keymap: Keymap; command: string }) {
  const keys = commandKeys(keymap, command);
  if (keys.length > 0) {
    return (
      <div className="ev-desc-section">
        <span className="ev-desc-heading">{DESCRIBE_TEXT.keys}</span>
        <KeyPlaceList entries={keys} />
      </div>
    );
  }
  const keyless = keymap.keyless.has(command);
  return (
    <div className="ev-desc-section" data-testid="ypaseo-evil-describe-keyless">
      <span className="ev-desc-heading">{DESCRIBE_TEXT.keys}</span>
      <p className="ev-desc-text">{keyless ? HELP_TEXT.noKeyOnPurpose : HELP_TEXT.noKey}</p>
      {keyless ? <p className="ev-desc-muted">{keylessReason(command)}</p> : null}
    </div>
  );
}

export function EvilDescribeCommand({ command }: { command: string }) {
  const keymap = useKeymapInForce();
  const { registry } = getEvilRuntime();
  const found = registry.get(command);
  const need = found ? commandNeed(found) : null;
  const aliases = found?.aliases ?? [];
  return (
    <HelpShell
      title={HELP_TEXT.describeCommandTitle}
      subtitle={DESCRIBE_TEXT.commandSubtitle}
      size="narrow"
      placement="top"
      testId="ypaseo-evil-describe-command"
      hints={CARD_HINTS}
      filter={null}
      footer={null}
    >
      <div className="ev-desc">
        <CommandName command={command} />
        <Description command={found ?? null} />
        <div className="ev-desc-status" data-testid="ypaseo-evil-describe-status">
          <StatusPill need={need} />
        </div>
        <CommandKeys keymap={keymap} command={command} />
        {aliases.length > 0 ? (
          <div className="ev-desc-section">
            <span className="ev-desc-heading">{DESCRIBE_TEXT.aliases}</span>
            <p className="ev-desc-text">{aliases.join(", ")}</p>
          </div>
        ) : null}
      </div>
    </HelpShell>
  );
}
