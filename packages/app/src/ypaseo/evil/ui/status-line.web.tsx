// YPaseo fork: see YPASEO.md. Evil's status line: a reserved row under the sidebar and content
// (app/_layout.tsx renders it after the workspace chrome), showing the mode, where keys act, the
// pending count and sequence, and the last feedback.
import { useEvilUiStore, type EvilUiState } from "../engine/store";
import { pendingLabel } from "../engine/controller.web";
import { positionText } from "../commands/list-motion";
import { Chord } from "./keycaps.web";

type BadgeTone = "normal" | "insert" | "leader" | "local" | "capture" | "raw";

interface Badge {
  text: string;
  tone: BadgeTone;
}

const RAW_BADGES = { terminal: "TERM", editor: "EDITOR", web: "WEB" } as const;

function badgeFor(state: EvilUiState): Badge {
  if (state.captureBadge) return { text: state.captureBadge, tone: "capture" };
  if (state.capture === "leader") return { text: "LEADER", tone: "leader" };
  if (state.capture === "local") {
    const context = state.contexts[0];
    return { text: context ? `LOCAL · ${context.toUpperCase()}` : "LOCAL", tone: "local" };
  }
  if (state.mode === "insert") return { text: "INSERT", tone: "insert" };
  if (state.mode === "raw" && state.rawSurface) {
    return { text: RAW_BADGES[state.rawSurface], tone: "raw" };
  }
  return { text: "NORMAL", tone: "normal" };
}

function regionText(state: EvilUiState): string {
  if (state.mode === "dialog") return "dialog";
  if (state.region === "sidebar" || !state.tabKind) return state.region;
  return `${state.region} · ${state.tabKind.replaceAll("_", " ")}`;
}

function PendingEcho({ count, pending }: { count: string; pending: readonly string[] }) {
  if (!count && pending.length === 0) {
    return null;
  }
  const label = pending.length > 0 ? pendingLabel(pending) : "";
  const sequence = pending.length > 0 ? `${pending.join(" ")} -` : "";
  return (
    <>
      <span className="ev-pending" data-testid="ypaseo-evil-pending">
        {[count, sequence].filter(Boolean).join(" ")}
      </span>
      {label ? <span className="ev-pending-label">+{label}</span> : null}
    </>
  );
}

export function EvilStatusLine() {
  const state = useEvilUiStore();
  const badge = badgeFor(state);
  const context = state.contexts[0] ?? null;
  return (
    <div className="ev-modeline" data-testid="ypaseo-evil-status-line" aria-hidden="true">
      <span className="ev-mode" data-mode={badge.tone} data-testid="ypaseo-evil-mode">
        {badge.text}
      </span>
      <span className="ev-region" data-testid="ypaseo-evil-region">
        {regionText(state)}
      </span>
      {context && state.capture !== "local" ? <span className="ev-pill">{context}</span> : null}
      <PendingEcho count={state.count} pending={state.pending} />
      {state.feedback ? (
        <span className="ev-feedback" data-testid="ypaseo-evil-feedback">
          {state.feedback.text}
        </span>
      ) : null}
      <span className="ev-spacer" />
      {state.listPosition ? (
        <span className="ev-position" data-testid="ypaseo-evil-position">
          {positionText(state.listPosition.index, state.listPosition.total)}
        </span>
      ) : null}
      <span className="ev-cues">
        <Chord keys="SPC" /> leader · <Chord keys="," /> local · <Chord keys="M-x" /> commands
      </span>
    </div>
  );
}
