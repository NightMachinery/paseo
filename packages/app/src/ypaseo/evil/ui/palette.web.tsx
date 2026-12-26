// YPaseo fork: see YPASEO.md. Evil's M-x palette (and SPC h f's command picker, and the pickers of
// SPC SPC, SPC RET and SPC ,), anchored in the upper third so the input never moves while the list
// narrows. Each row: the label with the typed words highlighted, the id in muted mono (or a `stock`
// tag for a command-center entry, or a place's detail), and on the right the command's key, what
// it needs when it cannot run here, or a workspace's status. The finder tags each row with its
// kind. engine/palette.web.ts owns the state and the keys.
import { useCallback, useEffect, useRef } from "react";
import type { ChangeEvent, PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { MxRange } from "../commands/mx";
import {
  closePalette,
  isInsertPicker,
  PALETTE_SURFACE_ATTRIBUTE,
  paletteEntries,
  paletteRows,
  pickPaletteRow,
  setPaletteQuery,
  type PaletteRow,
} from "../engine/palette.web";
import { useEvilUiStore, type EvilPaletteState } from "../engine/store";
import { Chord } from "./keycaps.web";
import { useKeymapInForce } from "./keymap-in-force.web";

/** Rows rendered at most; more matches than this means the words are too few to be useful. */
const MAX_ROWS = 200;

const PALETTE_TEXT = {
  run: "M-x",
  describe: "Describe command",
  runPlaceholder: "Run a command: words in any order, or initials",
  describePlaceholder: "Pick a command to describe",
  find: "Find",
  findPlaceholder: "Go to a workspace, tab or agent, or run a command",
  workspace: "Workspace",
  workspacePlaceholder: "Switch to a workspace: its name, project or branch",
  tab: "Tab",
  tabPlaceholder: "Switch to a tab: its name or kind",
  agentId: "Insert agent id",
  agentIdPlaceholder: "Pick an agent: its title, workspace, model or id",
  deskAgentId: "Insert agent id from desk",
  deskAgentIdPlaceholder: "Pick a desk node: its path or its agent's title",
  starter: "Start a workspace",
  starterPlaceholder: "Pick what to open: its name, or the program that offers it",
  empty: "No command matches",
  emptyFind: "Nothing matches",
  emptyWorkspace: "No workspace matches",
  emptyTab: "No tab matches",
  emptyAgent: "No agent matches",
  emptyDesk: "No desk node matches",
  emptyStarter: "Nothing matches",
  loading: "Reading…",
  inserts: "insert",
  insertsMore: "insert and pick another",
  switches: "switch",
  goes: "go",
  opens: "open",
  move: "move",
  runs: "run",
  describes: "describe",
  history: "history",
  close: "close",
  stock: "stock",
  command: "command",
} as const;

type Purpose = EvilPaletteState["purpose"];

interface LabelPart {
  text: string;
  hit: boolean;
  at: number;
}

function labelParts(label: string, highlights: readonly MxRange[]): LabelPart[] {
  const parts: LabelPart[] = [];
  let at = 0;
  for (const range of highlights) {
    if (range.start > at) {
      parts.push({ text: label.slice(at, range.start), hit: false, at });
    }
    parts.push({ text: label.slice(range.start, range.end), hit: true, at: range.start });
    at = range.end;
  }
  if (at < label.length) {
    parts.push({ text: label.slice(at), hit: false, at });
  }
  return parts;
}

function Highlighted(props: { label: string; highlights: readonly MxRange[] }) {
  return (
    <>
      {labelParts(props.label, props.highlights).map((part) =>
        part.hit ? (
          <mark className="ev-pal-hit" key={part.at}>
            {part.text}
          </mark>
        ) : (
          <span key={part.at}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** Keeps focus in the input when a row is clicked. */
function keepInputFocus(event: PointerEvent<HTMLDivElement>) {
  event.preventDefault();
}

function closeOnScrim(event: PointerEvent<HTMLDivElement>) {
  if (event.target === event.currentTarget) {
    closePalette("dismissed");
  }
}

function setQuery(event: ChangeEvent<HTMLInputElement>) {
  setPaletteQuery(event.target.value);
}

/** The kind tag the finder puts on each row: workspace, tab, agent, command or stock. */
function kindTag(row: PaletteRow): string {
  const { entry } = row;
  if (entry.kind === "place") {
    return entry.place;
  }
  return entry.kind === "stock" ? PALETTE_TEXT.stock : PALETTE_TEXT.command;
}

function RowMeta({ row, purpose }: { row: PaletteRow; purpose: Purpose }) {
  const { entry } = row;
  const tag =
    purpose === "find" ? (
      <span className="ev-pal-tag" data-kind={kindTag(row)}>
        {kindTag(row)}
      </span>
    ) : null;
  if (entry.kind === "command") {
    return (
      <span className="ev-pal-meta">
        {tag}
        <span className="ev-pal-id">:{entry.id}</span>
      </span>
    );
  }
  return (
    <span className="ev-pal-meta">
      {tag ??
        (entry.kind === "stock" ? <span className="ev-pal-tag">{PALETTE_TEXT.stock}</span> : null)}
      {entry.detail ? <span className="ev-pal-detail">{entry.detail}</span> : null}
    </span>
  );
}

function RowKeys({ row }: { row: PaletteRow }) {
  if (row.entry.kind === "place") {
    const status = row.entry.status;
    return status ? (
      <span className="ev-pal-status" data-bucket={status.bucket}>
        {status.label}
      </span>
    ) : null;
  }
  if (row.need !== null) {
    return <span className="ev-pal-need">{row.need}</span>;
  }
  return row.keys ? <Chord keys={row.keys} /> : null;
}

function PaletteRowView(props: { row: PaletteRow; active: boolean; purpose: Purpose }) {
  const { row, active, purpose } = props;
  const onPick = useCallback(() => pickPaletteRow(row), [row]);
  return (
    <div
      className="ev-pal-row"
      data-active={active ? "true" : "false"}
      data-applies={row.need === null ? "true" : "false"}
      data-testid={`ypaseo-evil-mx-row-${row.entry.key}`}
      onPointerDown={keepInputFocus}
      onClick={onPick}
    >
      <span className="ev-pal-main">
        <span className="ev-pal-label">
          <Highlighted label={row.entry.label} highlights={row.highlights} />
        </span>
        <RowMeta row={row} purpose={purpose} />
      </span>
      <span className="ev-pal-keys">
        <RowKeys row={row} />
      </span>
    </div>
  );
}

const PROMPTS: Readonly<Record<Purpose, string>> = {
  run: PALETTE_TEXT.run,
  describe: PALETTE_TEXT.describe,
  find: PALETTE_TEXT.find,
  workspace: PALETTE_TEXT.workspace,
  tab: PALETTE_TEXT.tab,
  "agent-id": PALETTE_TEXT.agentId,
  "desk-agent-id": PALETTE_TEXT.deskAgentId,
  starter: PALETTE_TEXT.starter,
};

function promptText(palette: EvilPaletteState): string {
  const prompt = PROMPTS[palette.purpose];
  return palette.purpose === "run" && palette.count !== null
    ? `${palette.count} ${prompt}`
    : prompt;
}

const PICK_VERBS: Readonly<Record<Purpose, string>> = {
  run: PALETTE_TEXT.runs,
  describe: PALETTE_TEXT.describes,
  find: PALETTE_TEXT.goes,
  workspace: PALETTE_TEXT.switches,
  tab: PALETTE_TEXT.switches,
  "agent-id": PALETTE_TEXT.inserts,
  "desk-agent-id": PALETTE_TEXT.inserts,
  starter: PALETTE_TEXT.opens,
};

const PLACEHOLDERS: Readonly<Record<Purpose, string>> = {
  run: PALETTE_TEXT.runPlaceholder,
  describe: PALETTE_TEXT.describePlaceholder,
  find: PALETTE_TEXT.findPlaceholder,
  workspace: PALETTE_TEXT.workspacePlaceholder,
  tab: PALETTE_TEXT.tabPlaceholder,
  "agent-id": PALETTE_TEXT.agentIdPlaceholder,
  "desk-agent-id": PALETTE_TEXT.deskAgentIdPlaceholder,
  starter: PALETTE_TEXT.starterPlaceholder,
};

const EMPTY_TEXTS: Readonly<Record<Purpose, string>> = {
  run: PALETTE_TEXT.empty,
  describe: PALETTE_TEXT.empty,
  find: PALETTE_TEXT.emptyFind,
  workspace: PALETTE_TEXT.emptyWorkspace,
  tab: PALETTE_TEXT.emptyTab,
  "agent-id": PALETTE_TEXT.emptyAgent,
  "desk-agent-id": PALETTE_TEXT.emptyDesk,
  starter: PALETTE_TEXT.emptyStarter,
};

function emptyText(palette: EvilPaletteState): string {
  if (palette.loading) {
    return PALETTE_TEXT.loading;
  }
  const text = EMPTY_TEXTS[palette.purpose];
  return palette.query ? `${text} “${palette.query}”` : text;
}

function PaletteFoot({ purpose }: { purpose: Purpose }) {
  return (
    <div className="ev-pal-foot">
      <span>
        <Chord keys="C-n" /> <Chord keys="C-p" /> {PALETTE_TEXT.move}
      </span>
      <span>
        <Chord keys="RET" /> {PICK_VERBS[purpose]}
      </span>
      {isInsertPicker(purpose) ? (
        <span>
          <Chord keys="S-RET" /> {PALETTE_TEXT.insertsMore}
        </span>
      ) : null}
      <span>
        <Chord keys="M-p" /> <Chord keys="M-n" /> {PALETTE_TEXT.history}
      </span>
      <span>
        <Chord keys="ESC" /> {PALETTE_TEXT.close}
      </span>
    </div>
  );
}

const PALETTE_SURFACE_PROPS = { [PALETTE_SURFACE_ATTRIBUTE]: "palette" };

function PaletteDialog({ palette }: { palette: EvilPaletteState }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const keymap = useKeymapInForce();
  const rows = paletteRows(palette, keymap);
  const shown = rows.slice(0, MAX_ROWS);
  const total = paletteEntries(palette).length;
  const active = Math.min(palette.index, Math.max(0, shown.length - 1));
  const placeholder = PLACEHOLDERS[palette.purpose];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, palette.query]);

  return (
    <div
      className="ev-scrim"
      role="presentation"
      onPointerDown={closeOnScrim}
      {...PALETTE_SURFACE_PROPS}
    >
      <div
        className="ev-palette"
        role="dialog"
        aria-label={promptText(palette)}
        data-testid="ypaseo-evil-mx"
        data-purpose={palette.purpose}
      >
        <div className="ev-pal-head">
          <span className="ev-pal-prompt" data-testid="ypaseo-evil-mx-prompt">
            {promptText(palette)}
          </span>
          <input
            ref={inputRef}
            className="ev-pal-input"
            value={palette.query}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            data-testid="ypaseo-evil-mx-input"
            onChange={setQuery}
          />
          <span className="ev-pal-count" data-testid="ypaseo-evil-mx-count">
            {rows.length}/{total}
          </span>
        </div>
        <div className="ev-pal-list" ref={listRef} data-testid="ypaseo-evil-mx-list">
          {shown.length === 0 ? (
            <div className="ev-pal-empty">{emptyText(palette)}</div>
          ) : (
            shown.map((row, i) => (
              <PaletteRowView
                key={row.entry.key}
                row={row}
                active={i === active}
                purpose={palette.purpose}
              />
            ))
          )}
        </div>
        <PaletteFoot purpose={palette.purpose} />
      </div>
    </div>
  );
}

export function EvilPalette() {
  const palette = useEvilUiStore((state) => state.palette);
  if (!palette) {
    return null;
  }
  // A palette opened by a pick in another one (M-x running a picker) mounts afresh, so its input
  // takes focus again.
  return createPortal(<PaletteDialog key={palette.serial} palette={palette} />, document.body);
}
