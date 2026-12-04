// YPaseo fork: see YPASEO.md. Evil's M-x: every command by name, anchored in the upper third so
// the input never moves while results narrow. Each row shows the command's keys on the right, and
// a command that cannot run here shows what it needs. M2 brings amx ranking, orderless matching,
// history and highlighting; this one narrows by substring.
import { useCallback, useEffect, useRef } from "react";
import type { ChangeEvent, PointerEvent } from "react";
import { createPortal } from "react-dom";
import { commandNeed, type EvilCommand } from "../commands/registry";
import { runEvilCommand, setPaletteKeyListener, type PaletteKey } from "../engine/controller.web";
import { closePalette } from "../engine/palette.web";
import { getEvilRuntime, keysForCommand } from "../engine/runtime.web";
import { useEvilUiStore } from "../engine/store";
import { Chord } from "./keycaps.web";

interface PaletteRow {
  command: EvilCommand;
  keys: string[];
  need: string | null;
}

function paletteRows(query: string): PaletteRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows: PaletteRow[] = [];
  for (const command of getEvilRuntime().registry.list()) {
    if (!command.palette) {
      continue;
    }
    const haystack = [command.label, command.id, ...command.aliases].join(" ").toLowerCase();
    if (words.every((word) => haystack.includes(word))) {
      rows.push({
        command,
        keys: keysForCommand(command.id).slice(0, 2),
        need: commandNeed(command),
      });
    }
  }
  const applicable = rows.filter((row) => row.need === null);
  const unavailable = rows.filter((row) => row.need !== null);
  return [...applicable, ...unavailable];
}

function runRow(row: PaletteRow | undefined) {
  if (!row) {
    return;
  }
  closePalette({ picked: true });
  runEvilCommand(row.command.id);
}

function step(index: number, by: number, total: number): number {
  if (total === 0) {
    return 0;
  }
  return (index + by + total) % total;
}

/** Keeps focus in the input when a row is clicked. */
function keepInputFocus(event: PointerEvent<HTMLDivElement>) {
  event.preventDefault();
}

function closeOnScrim(event: PointerEvent<HTMLDivElement>) {
  if (event.target === event.currentTarget) {
    closePalette({ picked: false });
  }
}

function setQuery(event: ChangeEvent<HTMLInputElement>) {
  useEvilUiStore.setState({ palette: { query: event.target.value, index: 0 } });
}

function PaletteRowView(props: { row: PaletteRow; active: boolean }) {
  const { row, active } = props;
  const onPick = useCallback(() => runRow(row), [row]);
  return (
    <div
      className="ev-pal-row"
      data-active={active ? "true" : "false"}
      data-applies={row.need === null ? "true" : "false"}
      data-testid={`ypaseo-evil-mx-row-${row.command.id}`}
      onPointerDown={keepInputFocus}
      onClick={onPick}
    >
      <span className="ev-pal-main">
        <span className="ev-pal-label">{row.command.label}</span>
        <span className="ev-pal-id">:{row.command.id}</span>
      </span>
      <span className="ev-pal-keys">
        {row.need !== null ? <span className="ev-pal-need">{row.need}</span> : null}
        {row.keys.map((keys) => (
          <Chord keys={keys} key={keys} />
        ))}
      </span>
    </div>
  );
}

function PaletteDialog(props: { query: string; index: number }) {
  const { query, index } = props;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rows = paletteRows(query);
  const total = getEvilRuntime()
    .registry.list()
    .filter((command) => command.palette).length;
  const active = Math.min(index, Math.max(0, rows.length - 1));

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  useEffect(() => {
    function onKey(key: PaletteKey) {
      const state = useEvilUiStore.getState().palette;
      if (!state) {
        return;
      }
      const current = paletteRows(state.query);
      if (key === "run") {
        runRow(current[Math.min(state.index, current.length - 1)]);
        return;
      }
      const by = key === "next" ? 1 : -1;
      useEvilUiStore.setState({
        palette: {
          ...state,
          index: step(Math.min(state.index, current.length - 1), by, current.length),
        },
      });
    }
    setPaletteKeyListener(onKey);
    return () => setPaletteKeyListener(null);
  }, []);

  return (
    <div className="ev-scrim" role="presentation" onPointerDown={closeOnScrim}>
      <div className="ev-palette" role="dialog" aria-label="M-x" data-testid="ypaseo-evil-mx">
        <div className="ev-pal-head">
          <span className="ev-pal-prompt">M-x</span>
          <input
            ref={inputRef}
            className="ev-pal-input"
            value={query}
            placeholder="Run a command: type words of its name"
            autoComplete="off"
            spellCheck={false}
            data-testid="ypaseo-evil-mx-input"
            onChange={setQuery}
          />
          <span className="ev-pal-count">
            {rows.length}/{total}
          </span>
        </div>
        <div className="ev-pal-list" ref={listRef}>
          {rows.length === 0 ? (
            <div className="ev-pal-empty">No command matches “{query}”</div>
          ) : (
            rows.map((row, i) => (
              <PaletteRowView key={row.command.id} row={row} active={i === active} />
            ))
          )}
        </div>
        <div className="ev-pal-foot">
          <span>
            <Chord keys="C-n" /> <Chord keys="C-p" /> move
          </span>
          <span>
            <Chord keys="RET" /> run
          </span>
          <span>
            <Chord keys="ESC" /> close
          </span>
        </div>
      </div>
    </div>
  );
}

export function EvilPalette() {
  const palette = useEvilUiStore((state) => state.palette);
  if (!palette) {
    return null;
  }
  return createPortal(<PaletteDialog query={palette.query} index={palette.index} />, document.body);
}
