// YPaseo fork: see YPASEO.md. The docked which-key drawer: after a short pause inside a sequence,
// it lists what can follow, flush above the status line. Groups (+tab) and commands are told
// apart; only commands that apply here are listed; a `:global` chord carries a "global" tag. A run
// of numbered commands (SPC 1 to SPC 9) folds into one row.
import { createPortal } from "react-dom";
import { pendingContinuations, pendingLabel } from "../engine/controller.web";
import type { Continuation } from "../keymap/effective";
import { foldDigitRuns } from "../keymap/digit-runs";
import { useEvilUiStore } from "../engine/store";
import { useUserKeysStore } from "../keymap/user-keys";
import { Chord } from "./keycaps.web";

interface WhichKeyRow {
  key: string;
  label: string;
  kind: Continuation["kind"];
  command: string | null;
  global: boolean;
}

function whichKeyRows(rows: readonly Continuation[]): WhichKeyRow[] {
  return foldDigitRuns(
    rows.map((row) => ({
      key: row.key,
      label: row.label,
      kind: row.kind,
      command: row.kind === "command" ? row.command : null,
      global: row.kind === "command" && row.global === true,
    })),
  );
}

/**
 * The rows under the pending keys. The version argument is not read: it makes the compiled cache
 * key on the keymap in force as well as on the pending keys.
 */
function rowsUnder(pending: readonly string[], _keymapVersion: number): WhichKeyRow[] {
  return whichKeyRows(pendingContinuations(pending));
}

export function EvilWhichKey() {
  const open = useEvilUiStore((state) => state.whichKeyOpen);
  const pending = useEvilUiStore((state) => state.pending);
  const capture = useEvilUiStore((state) => state.capture);
  const context = useEvilUiStore((state) => state.contexts[0] ?? null);
  const keymapVersion = useUserKeysStore((state) => state.keymapVersion);
  if (!open || pending.length === 0) {
    return null;
  }
  const rows = rowsUnder(pending, keymapVersion);
  if (rows.length === 0) {
    return null;
  }
  const label = pendingLabel(pending);
  return createPortal(
    <div className="ev-whichkey" role="status" data-testid="ypaseo-evil-which-key">
      <div className="ev-wk-head">
        <Chord keys={pending.join(" ")} />
        {label ? <span className="ev-wk-title">{label}</span> : null}
        {capture === "local" && context ? (
          <span className="ev-wk-pill">localleader · {context}</span>
        ) : null}
        <span className="ev-wk-controls">
          <span>
            <Chord keys="DEL" /> back
          </span>
          <span>
            <Chord keys="ESC" /> cancel
          </span>
        </span>
      </div>
      <div className="ev-wk-grid">
        {rows.map((row) => (
          <div className="ev-wk-row" key={row.key}>
            <span className="ev-wk-key">
              <kbd className="ev-kbd">{row.key}</kbd>
            </span>
            <span className="ev-wk-label" data-kind={row.kind}>
              {row.kind === "group" ? `+${row.label}` : row.label}
            </span>
            {row.global ? <span className="ev-wk-tag">global</span> : null}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
