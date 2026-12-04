// YPaseo fork: see YPASEO.md. The frame every help view shares: a scrim, a dialog that takes
// focus while it is open (engine/help.web.ts keeps the keys), a header with the title and the
// view's keys, a scrolling body and an optional footer. Also the key lists the views show.
import { useEffect, useRef } from "react";
import type { ChangeEvent, PointerEvent, ReactNode } from "react";
import {
  closeHelp,
  HELP_FILTER_ATTRIBUTE,
  HELP_SCROLLER_ATTRIBUTE,
  HELP_SURFACE_ATTRIBUTE,
  setHelpFilter,
} from "../engine/help.web";
import { HELP_TEXT } from "../commands/help";
import { Chord } from "./keycaps.web";
import { groupKeys } from "./key-groups";

const HELP_SURFACE_PROPS = { [HELP_SURFACE_ATTRIBUTE]: "help" };
const HELP_SCROLLER_PROPS = { [HELP_SCROLLER_ATTRIBUTE]: "true" };
const HELP_FILTER_PROPS = { [HELP_FILTER_ATTRIBUTE]: "true" };

/** A key and what it does, for a header's controls. */
export interface KeyHintData {
  keys: readonly string[];
  text: string;
}

function onFilter(event: ChangeEvent<HTMLInputElement>) {
  setHelpFilter(event.target.value);
}

/** The binding list's filter box, under its header. */
function FilterBox({ value }: { value: string }) {
  return (
    <div className="ev-help-filter">
      <input
        value={value}
        placeholder={HELP_TEXT.bindingsFilter}
        autoComplete="off"
        spellCheck={false}
        data-testid="ypaseo-evil-help-filter"
        onChange={onFilter}
        {...HELP_FILTER_PROPS}
      />
    </div>
  );
}

function closeOnScrim(event: PointerEvent<HTMLDivElement>) {
  if (event.target === event.currentTarget) {
    closeHelp("dismissed");
  }
}

/**
 * Equivalent keys as keycaps, separated by a quiet slash. Chords that differ only in their last
 * key share their first keys (`C-w` `h` / `j` / `k` / `l`). A line breaks only between
 * alternatives, and a slash stays with the key after it.
 */
export function KeyList({ keys }: { keys: readonly string[] }) {
  const groups = groupKeys(keys);
  return (
    <span className="ev-keylist">
      {groups.map((group, at) => (
        <span className="ev-keygroup" key={`${group.prefix.join(" ")}|${group.finals.join(" ")}`}>
          {group.finals.map((final, index) => (
            <span className="ev-keyalt" key={final}>
              {at > 0 || index > 0 ? <span className="ev-or">/</span> : null}
              <Chord keys={index === 0 ? [...group.prefix, final].join(" ") : final} />
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

/** A key and what it does, for the header's controls and the footers. */
export function KeyHint({ keys, text }: { keys: readonly string[]; text: string }) {
  return (
    <span>
      <KeyList keys={keys} /> {text}
    </span>
  );
}

export function HelpShell(props: {
  title: string;
  subtitle: string;
  size: "wide" | "medium" | "narrow";
  placement: "center" | "top";
  testId: string;
  hints: readonly KeyHintData[];
  /** The filter box's text, or null for a view without one. */
  filter: string | null;
  footer: ReactNode;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);
  return (
    <div
      className="ev-scrim"
      role="presentation"
      data-ypaseo-evil-placement={props.placement}
      onPointerDown={closeOnScrim}
      {...HELP_SURFACE_PROPS}
    >
      <div
        ref={dialogRef}
        className="ev-help"
        role="dialog"
        aria-label={props.title}
        tabIndex={-1}
        data-size={props.size}
        data-testid={props.testId}
      >
        <div className="ev-help-head">
          <div className="ev-help-titles">
            <h2 className="ev-help-title">{props.title}</h2>
            <span className="ev-help-sub">{props.subtitle}</span>
          </div>
          <span className="ev-help-controls">
            {props.hints.map((hint) => (
              <KeyHint keys={hint.keys} text={hint.text} key={hint.text} />
            ))}
          </span>
        </div>
        {props.filter === null ? null : <FilterBox value={props.filter} />}
        <div className="ev-help-body" {...HELP_SCROLLER_PROPS}>
          {props.children}
        </div>
        {props.footer ? <div className="ev-help-foot">{props.footer}</div> : null}
      </div>
    </div>
  );
}
