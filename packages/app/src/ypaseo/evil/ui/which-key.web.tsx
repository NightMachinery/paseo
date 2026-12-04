// YPaseo fork: see YPASEO.md. The docked which-key drawer: after a short pause inside a sequence,
// it lists what can follow, flush above the status line. Groups (+tab) and commands are told
// apart; only commands that apply here are listed.
import { createPortal } from "react-dom";
import { pendingContinuations, pendingLabel } from "../engine/controller.web";
import { useEvilUiStore } from "../engine/store";
import { Chord } from "./keycaps.web";

export function EvilWhichKey() {
  const open = useEvilUiStore((state) => state.whichKeyOpen);
  const pending = useEvilUiStore((state) => state.pending);
  const capture = useEvilUiStore((state) => state.capture);
  const context = useEvilUiStore((state) => state.contexts[0] ?? null);
  if (!open || pending.length === 0) {
    return null;
  }
  const rows = pendingContinuations(pending);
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
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
