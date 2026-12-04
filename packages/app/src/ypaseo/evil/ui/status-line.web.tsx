// YPaseo fork: see YPASEO.md. Evil's status line: a reserved row under the sidebar and content
// (app/_layout.tsx renders it after the workspace chrome), showing the mode, where keys act, the
// pending count and sequence, and the last feedback.
import { useEvilUiStore, type EvilUiState } from "../engine/store";
import { pendingLabel } from "../engine/controller.web";
import { positionText } from "../commands/list-motion";
import type { Keymap } from "../keymap/effective";
import { Chord } from "./keycaps.web";
import { useKeymapInForce } from "./keymap-in-force.web";

const STATUS_TEXT = {
  leader: "leader",
  local: "local",
  commands: "commands",
  normal: "Normal mode",
} as const;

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

/**
 * The count and the keys typed so far, the keys as keycaps (`3` `g`, `,`), the same way for every
 * prefix; the group's name follows (+go). The text content reads "3 g" for tests and screen
 * readers.
 */
function PendingEcho({ count, pending }: { count: string; pending: readonly string[] }) {
  if (!count && pending.length === 0) {
    return null;
  }
  const label = pending.length > 0 ? pendingLabel(pending) : "";
  return (
    <>
      <span className="ev-pending" data-testid="ypaseo-evil-pending">
        {count ? <span className="ev-pending-count">{count}</span> : null}
        {count && pending.length > 0 ? " " : null}
        {pending.length > 0 ? <Chord keys={pending.join(" ")} spaced /> : null}
      </span>
      {label ? <span className="ev-pending-label">+{label}</span> : null}
    </>
  );
}

/**
 * A key bound to a command in one map, or "": a chord with a modifier first (M-x works in text
 * boxes too, so it is the one worth learning), else the first in file order.
 */
function keyIn(keymap: Keymap, map: "normal" | "raw", command: string): string {
  const chords = [...(keymap.maps.get(map)?.binds ?? [])]
    .filter(([, bound]) => bound.command === command)
    .map(([chord]) => chord);
  return chords.find((chord) => /^[CMs]-/.test(chord)) ?? chords[0] ?? "";
}

/**
 * The keys to start from, for the mode in force: the leader, the localleader and M-x in Normal
 * mode; how to get back to Normal mode in a text box or a raw surface (where plain keys type).
 */
function ModeCues({ state, keymap }: { state: EvilUiState; keymap: Keymap }) {
  if (state.mode === "insert" || state.mode === "raw") {
    const back = state.mode === "raw" ? keyIn(keymap, "raw", "escape") : "ESC";
    return (
      <span className="ev-cues">
        {back ? (
          <>
            <Chord keys={back} /> {STATUS_TEXT.normal}
          </>
        ) : null}
        {state.mode === "insert" ? (
          <>
            {" · "}
            <Chord keys="M-x" /> {STATUS_TEXT.commands}
          </>
        ) : null}
      </span>
    );
  }
  const local = keymap.localleader[0] ?? "";
  const mx = keyIn(keymap, "normal", "m-x");
  return (
    <span className="ev-cues">
      <Chord keys="SPC" /> {STATUS_TEXT.leader}
      {local ? (
        <>
          {" · "}
          <Chord keys={local} /> {STATUS_TEXT.local}
        </>
      ) : null}
      {mx ? (
        <>
          {" · "}
          <Chord keys={mx} /> {STATUS_TEXT.commands}
        </>
      ) : null}
    </span>
  );
}

export function EvilStatusLine() {
  const state = useEvilUiStore();
  const keymap = useKeymapInForce();
  const badge = badgeFor(state);
  const context = state.contexts[0] ?? null;
  const local = keymap.localleader[0] ?? "";
  return (
    <div className="ev-modeline" data-testid="ypaseo-evil-status-line" aria-hidden="true">
      <span className="ev-mode" data-mode={badge.tone} data-testid="ypaseo-evil-mode">
        {badge.text}
      </span>
      <span className="ev-region" data-testid="ypaseo-evil-region">
        {regionText(state)}
      </span>
      {context && state.capture !== "local" ? (
        // The localleader's key, drawn before the context (CSS, from data-key, so the text stays
        // the context's name): it says that key has actions here.
        <span className="ev-pill" data-key={local || undefined} data-testid="ypaseo-evil-context">
          {context}
        </span>
      ) : null}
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
      <ModeCues state={state} keymap={keymap} />
    </div>
  );
}
