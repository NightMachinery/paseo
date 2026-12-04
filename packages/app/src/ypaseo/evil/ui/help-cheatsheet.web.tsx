// YPaseo fork: see YPASEO.md. The `?` cheatsheet: curated cards of the keys worth learning first
// (commands/help.ts names them by command id), with the keys looked up in the effective map, so
// a remapped key shows its new binding and an unbound command drops out of its card.
import {
  cheatsheetNow,
  EVIL_KEYMAP_FILE_PATH,
  HELP_TEXT,
  type CheatsheetCardNow,
} from "../commands/help";
import type { Keymap } from "../keymap/effective";
import { primaryKey } from "../keymap/effective";
import { useKeymapInForce } from "./keymap-in-force.web";
import { HelpShell, KeyHint, KeyList, type KeyHintData } from "./help-shell.web";

const CHEATSHEET_TEXT = {
  everyKey: "every key",
  close: "close",
  escape: "ESC backs out one step at a time.",
  bindings: "every key",
  describeKey: "describe a key",
  describeCommand: "describe a command",
  stock: "Paseo's own shortcuts",
  file: "Your keys:",
} as const;

const CHEATSHEET_HINTS: readonly KeyHintData[] = [
  { keys: ["TAB"], text: CHEATSHEET_TEXT.everyKey },
  { keys: ["q", "ESC"], text: CHEATSHEET_TEXT.close },
];

function footerHints(keymap: Keymap): KeyHintData[] {
  const hints: { command: string; text: string }[] = [
    { command: "bindings", text: CHEATSHEET_TEXT.bindings },
    { command: "describe-key", text: CHEATSHEET_TEXT.describeKey },
    { command: "describe-command", text: CHEATSHEET_TEXT.describeCommand },
    { command: "stock-shortcuts", text: CHEATSHEET_TEXT.stock },
  ];
  const out: KeyHintData[] = [];
  for (const hint of hints) {
    const keys = primaryKey(keymap, hint.command);
    if (keys) {
      out.push({ keys: [keys], text: hint.text });
    }
  }
  return out;
}

function Card({ card }: { card: CheatsheetCardNow }) {
  return (
    <section className="ev-card" data-testid="ypaseo-evil-cheatsheet-card">
      <h3 className="ev-card-title">{card.title}</h3>
      {card.rows.map((row) => (
        <div className="ev-card-row" key={row.text}>
          <KeyList keys={row.keys} />
          <span>{row.text}</span>
        </div>
      ))}
    </section>
  );
}

function CheatsheetBody({ keymap }: { keymap: Keymap }) {
  const cards = cheatsheetNow(keymap);
  const hints = footerHints(keymap);
  const footer = (
    <>
      {CHEATSHEET_TEXT.escape}{" "}
      {hints.map((hint) => (
        <span key={hint.text}>
          <KeyHint keys={hint.keys} text={hint.text} />
          {" · "}
        </span>
      ))}
      {CHEATSHEET_TEXT.file} <span className="ev-mono">{EVIL_KEYMAP_FILE_PATH}</span>
    </>
  );
  return (
    <HelpShell
      title={HELP_TEXT.cheatsheetTitle}
      subtitle={HELP_TEXT.cheatsheetSubtitle}
      size="wide"
      placement="center"
      testId="ypaseo-evil-cheatsheet"
      hints={CHEATSHEET_HINTS}
      filter={null}
      footer={footer}
    >
      <div className="ev-cards">
        {cards.map((card) => (
          <Card card={card} key={card.title} />
        ))}
      </div>
    </HelpShell>
  );
}

export function EvilCheatsheet() {
  const keymap = useKeymapInForce();
  return <CheatsheetBody keymap={keymap} />;
}
