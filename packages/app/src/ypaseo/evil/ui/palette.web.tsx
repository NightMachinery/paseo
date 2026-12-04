// YPaseo fork: see YPASEO.md. Evil's M-x palette (and SPC h f's command picker), anchored in the
// upper third so the input never moves while the list narrows. Each row: the label with the typed
// words highlighted, the id in muted mono (or a `stock` tag for a command-center entry), and on
// the right the command's key, or what it needs when it cannot run here. engine/palette.web.ts
// owns the state and the keys.
import { useCallback, useEffect, useRef } from "react";
import type { ChangeEvent, PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { MxRange } from "../commands/mx";
import {
  closePalette,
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
  tab: "Tab",
  tabPlaceholder: "Switch to a tab: its name or kind",
  empty: "No command matches",
  emptyTab: "No tab matches",
  switches: "switch",
  move: "move",
  runs: "run",
  describes: "describe",
  history: "history",
  close: "close",
  stock: "stock",
} as const;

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

function RowMeta({ row, purpose }: { row: PaletteRow; purpose: EvilPaletteState["purpose"] }) {
  const { entry } = row;
  if (entry.kind === "stock") {
    return (
      <span className="ev-pal-meta">
        {purpose === "tab" ? null : <span className="ev-pal-tag">{PALETTE_TEXT.stock}</span>}
        {entry.detail ? <span className="ev-pal-detail">{entry.detail}</span> : null}
      </span>
    );
  }
  return (
    <span className="ev-pal-meta">
      <span className="ev-pal-id">:{entry.id}</span>
    </span>
  );
}

function RowKeys({ row }: { row: PaletteRow }) {
  if (row.need !== null) {
    return <span className="ev-pal-need">{row.need}</span>;
  }
  return row.keys ? <Chord keys={row.keys} /> : null;
}

function PaletteRowView(props: {
  row: PaletteRow;
  active: boolean;
  purpose: EvilPaletteState["purpose"];
}) {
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

function promptText(palette: EvilPaletteState): string {
  if (palette.purpose === "describe") {
    return PALETTE_TEXT.describe;
  }
  if (palette.purpose === "tab") {
    return PALETTE_TEXT.tab;
  }
  return palette.count === null ? PALETTE_TEXT.run : `${palette.count} ${PALETTE_TEXT.run}`;
}

const PICK_VERBS: Readonly<Record<EvilPaletteState["purpose"], string>> = {
  run: PALETTE_TEXT.runs,
  describe: PALETTE_TEXT.describes,
  tab: PALETTE_TEXT.switches,
};

const PLACEHOLDERS: Readonly<Record<EvilPaletteState["purpose"], string>> = {
  run: PALETTE_TEXT.runPlaceholder,
  describe: PALETTE_TEXT.describePlaceholder,
  tab: PALETTE_TEXT.tabPlaceholder,
};

function PaletteFoot({ purpose }: { purpose: EvilPaletteState["purpose"] }) {
  return (
    <div className="ev-pal-foot">
      <span>
        <Chord keys="C-n" /> <Chord keys="C-p" /> {PALETTE_TEXT.move}
      </span>
      <span>
        <Chord keys="RET" /> {PICK_VERBS[purpose]}
      </span>
      {purpose === "tab" ? null : (
        <span>
          <Chord keys="M-p" /> <Chord keys="M-n" /> {PALETTE_TEXT.history}
        </span>
      )}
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
            <div className="ev-pal-empty">
              {palette.purpose === "tab" ? PALETTE_TEXT.emptyTab : PALETTE_TEXT.empty} “
              {palette.query}”
            </div>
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
  return createPortal(<PaletteDialog palette={palette} />, document.body);
}
