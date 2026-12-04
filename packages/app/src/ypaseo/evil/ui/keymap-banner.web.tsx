// YPaseo fork: see YPASEO.md. Lists what is wrong with the user's keys.edn while its last good
// keymap stays in force: one line per problem up to a few, then a count. Hidden for the session
// with SPC h x or the close button; a later read that still finds problems shows it again, and a
// clean read clears it. Mounting it starts loading the user's file (SPC f e d and SPC h r use the
// same loader).
import { useEffect } from "react";
import { evilKeymapSource, setEvilUserKeysLoader } from "../commands/keymap-file";
import { cancelPendingSequence } from "../engine/controller.web";
import { buildEvilKeymap, keysForCommand, setEvilKeymap } from "../engine/runtime.web";
import { showEvilFeedback } from "../engine/store";
import {
  createUserKeysLoader,
  describeUserKeysProblem,
  hideUserKeysBanner,
  isUserKeysBannerShown,
  useUserKeysStore,
  type UserKeysLoader,
} from "../keymap/user-keys";
import { Chord } from "./keycaps.web";

const SHOWN_PROBLEMS = 3;
const HIDE_COMMAND = "keymap-problems-hide";

const BANNER_TEXT = {
  title: "keys.edn not applied",
  note: "the last good keys stay in force",
  hide: "hide",
  close: "Hide the keys.edn problems",
  more: (count: number) => `and ${count} more`,
} as const;

let loader: UserKeysLoader | null = null;

/** Loads the user's file now and on every change; returns the stop function. */
function startEvilUserKeys(): () => void {
  if (!loader) {
    loader = createUserKeysLoader({
      source: evilKeymapSource(),
      build: buildEvilKeymap,
      commit: setEvilKeymap,
      cancelPending: () => cancelPendingSequence(),
      feedback: (text) => showEvilFeedback(text),
    });
    setEvilUserKeysLoader(loader);
  }
  return loader.start();
}

/** The hide key under the keymap in force; the version makes it recompute after a reload. */
function hideKeyFor(keymapVersion: number): string | null {
  return keymapVersion >= 0 ? (keysForCommand(HIDE_COMMAND)[0] ?? null) : null;
}

function onHideClick(): void {
  hideUserKeysBanner();
}

export function EvilKeymapBanner() {
  const state = useUserKeysStore();
  useEffect(() => startEvilUserKeys(), []);
  if (!isUserKeysBannerShown(state)) {
    return null;
  }
  const shown = state.problems.slice(0, SHOWN_PROBLEMS);
  const rest = state.problems.length - shown.length;
  const hideKey = hideKeyFor(state.keymapVersion);
  return (
    <div className="ev-keyerr" role="alert" data-testid="ypaseo-evil-keymap-banner">
      <div className="ev-keyerr-body">
        <div className="ev-keyerr-head">
          <span className="ev-keyerr-title">{BANNER_TEXT.title}</span>
          {state.path ? <span className="ev-keyerr-path">{state.path}</span> : null}
          <span className="ev-keyerr-note">· {BANNER_TEXT.note}</span>
        </div>
        {shown.map((problem) => (
          <span
            className="ev-keyerr-line"
            data-testid="ypaseo-evil-keymap-problem"
            key={describeUserKeysProblem(problem)}
          >
            {describeUserKeysProblem(problem)}
          </span>
        ))}
        {rest > 0 ? (
          <span className="ev-keyerr-line ev-keyerr-more">{BANNER_TEXT.more(rest)}</span>
        ) : null}
      </div>
      {hideKey ? (
        <span className="ev-keyerr-hide">
          <Chord keys={hideKey} /> {BANNER_TEXT.hide}
        </span>
      ) : null}
      <button
        type="button"
        className="ev-keyerr-close"
        aria-label={BANNER_TEXT.close}
        title={BANNER_TEXT.close}
        data-testid="ypaseo-evil-keymap-banner-close"
        onClick={onHideClick}
      >
        ×
      </button>
    </div>
  );
}
