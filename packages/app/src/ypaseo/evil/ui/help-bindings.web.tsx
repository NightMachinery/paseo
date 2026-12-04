// YPaseo fork: see YPASEO.md. `SPC h b` (and `SPC ?`): every binding of the effective map, the
// maps the engine consults where the keys are now first, grouped by prefix, each command once
// with all its keys in that map. A filter narrows by key, name or id; rows the user's keys.edn
// added, replaced or removed are marked.
import {
  bindingSections,
  filterSections,
  HELP_TEXT,
  mapTitle,
  type BindingRow,
  type BindingSection,
  type HelpPlace,
  type RemovedRow,
} from "../commands/help";
import { getEvilRuntime } from "../engine/runtime.web";
import { useKeymapInForce } from "./keymap-in-force.web";
import { HelpShell, KeyList, type KeyHintData } from "./help-shell.web";

const BINDINGS_TEXT = {
  here: "here",
  subtitlePrefix: "Here first:",
  filter: "filter",
  scroll: "scroll",
  cheatsheet: "cheatsheet",
  close: "close",
  noMatch: "No key matches",
  replaces: "replaces",
} as const;

const BINDINGS_HINTS: readonly KeyHintData[] = [
  { keys: ["/"], text: BINDINGS_TEXT.filter },
  { keys: ["j", "k"], text: BINDINGS_TEXT.scroll },
  { keys: ["TAB"], text: BINDINGS_TEXT.cheatsheet },
  { keys: ["q"], text: BINDINGS_TEXT.close },
];

function sourceMark(row: BindingRow): string | null {
  if (row.source.kind === "built-in") {
    return null;
  }
  const where = `${HELP_TEXT.yourFile}, line ${row.source.line}`;
  const replaced = row.source.replaced;
  return replaced && replaced !== row.command
    ? `${where}; ${BINDINGS_TEXT.replaces} :${replaced}`
    : where;
}

function BindingRowView({ row }: { row: BindingRow }) {
  const mark = sourceMark(row);
  return (
    <div className="ev-bind-row" data-testid={`ypaseo-evil-binding-${row.command}`}>
      <KeyList keys={row.keys} />
      <span className="ev-bind-label">{row.label}</span>
      <span className="ev-bind-side">
        {mark ? <span className="ev-bind-mark">{mark}</span> : null}
        <span className="ev-bind-id">:{row.command}</span>
      </span>
    </div>
  );
}

function RemovedRowView({ row }: { row: RemovedRow }) {
  return (
    <div className="ev-bind-row" data-removed="true" data-testid="ypaseo-evil-binding-removed">
      <KeyList keys={[row.chord]} />
      <span className="ev-bind-label">{row.label}</span>
      <span className="ev-bind-side">
        <span className="ev-bind-mark">
          {HELP_TEXT.removedByFile}, line {row.line}
        </span>
        <span className="ev-bind-id">:{row.command}</span>
      </span>
    </div>
  );
}

function SectionView({ section }: { section: BindingSection }) {
  return (
    <section className="ev-bind-section" data-testid={`ypaseo-evil-bindings-map-${section.map}`}>
      <div className="ev-bind-map">
        {section.title}
        {section.activeHere ? <span className="ev-bind-here">{BINDINGS_TEXT.here}</span> : null}
      </div>
      {section.groups.map((group) => (
        <div key={group.title}>
          <div className="ev-bind-group">{group.title}</div>
          {group.rows.map((row) => (
            <BindingRowView row={row} key={row.command} />
          ))}
        </div>
      ))}
      {section.removed.map((row) => (
        <RemovedRowView row={row} key={`${row.chord}:${row.command}`} />
      ))}
    </section>
  );
}

function hereText(place: HelpPlace): string {
  const maps = [...place.contexts, ...place.stack].map((map) => mapTitle(map));
  return `${BINDINGS_TEXT.subtitlePrefix} ${maps.join(", ")}`;
}

export function EvilBindings({ filter, place }: { filter: string; place: HelpPlace }) {
  const keymap = useKeymapInForce();
  const { registry } = getEvilRuntime();
  const sections = bindingSections({
    keymap,
    place,
    commands: { label: (id) => registry.get(id)?.label ?? id },
  });
  const shown = filterSections(sections, filter);
  return (
    <HelpShell
      title={HELP_TEXT.bindingsTitle}
      subtitle={hereText(place)}
      size="medium"
      placement="center"
      testId="ypaseo-evil-bindings"
      hints={BINDINGS_HINTS}
      filter={filter}
      footer={null}
    >
      {shown.length === 0 ? (
        <div className="ev-bind-empty">
          {BINDINGS_TEXT.noMatch} “{filter}”
        </div>
      ) : (
        shown.map((section) => <SectionView section={section} key={section.map} />)
      )}
    </HelpShell>
  );
}
