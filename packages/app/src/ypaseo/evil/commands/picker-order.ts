// YPaseo fork: see YPASEO.md. How the pickers order what they list: SPC SPC (find: places and
// commands), SPC RET (workspaces) and SPC , (tabs). They narrow with M-x's orderless matching
// (commands/mx.ts) and keep their own history, but order by place rather than by how often:
// - the most recently visited places lead (SPC RET and SPC ,, from the recent-places list that
//   Cmd+N and Cmd+M walk), then the most recently chosen entries, most recent first (the current
//   place does not count, so RET without typing goes somewhere else);
// - with words typed, a better match comes next;
// - then the source order: the sidebar's for workspaces, the tab bar's for tabs, then commands;
// - the current place is listed, never first.
// Pure: engine/palette.web.ts keeps the histories in localStorage under these keys.
import { matchMx, MX_RECENT, mxTerms, type MxHistory, type MxItem, type MxMatch } from "./mx";

/** Which picker: the universal finder, the workspace switcher or the tab switcher. */
export type EvilPicker = "find" | "workspace" | "tab";

/** Where each picker keeps what was chosen in it. */
export const PICKER_HISTORY_KEYS: Readonly<Record<EvilPicker, string>> = {
  find: "ypaseo.evil.find",
  workspace: "ypaseo.evil.workspace",
  tab: "ypaseo.evil.tab",
};

export interface PickerItem extends MxItem {
  /** Position in the source order (sidebar, tab bar, then commands). */
  order: number;
  /** The place shown now: listed, never first. */
  current: boolean;
}

function recencyOf(history: MxHistory, item: PickerItem): number {
  if (item.current) {
    return MX_RECENT;
  }
  const at = history.recent.slice(0, MX_RECENT).indexOf(item.key);
  return at < 0 ? MX_RECENT : at;
}

/** The history with the visited keys (most recent first) ahead of the chosen ones. */
export function withVisits(history: MxHistory, visited: readonly string[]): MxHistory {
  if (visited.length === 0) {
    return history;
  }
  return { ...history, recent: [...new Set([...visited, ...history.recent])] };
}

/** The items matching query, in picker order. An empty query matches every item. */
export function orderPicker<T extends PickerItem>(
  items: readonly T[],
  query: string,
  history: MxHistory,
): MxMatch<T>[] {
  const typed = mxTerms(query).length > 0;
  const matches: MxMatch<T>[] = [];
  for (const item of items) {
    const match = matchMx(item, query);
    if (match) {
      matches.push(match);
    }
  }
  matches.sort(
    (a, b) =>
      recencyOf(history, a.item) - recencyOf(history, b.item) ||
      (typed ? b.quality - a.quality : 0) ||
      a.item.order - b.item.order,
  );
  const first = matches[0];
  if (first?.item.current && matches.length > 1) {
    matches.splice(0, 1);
    matches.splice(1, 0, first);
  }
  return matches;
}

/**
 * Commands in the order M-x lists them with nothing typed (most often run, then shorter labels,
 * then A to Z), numbered from `from`: their source order after the places in the finder.
 */
export function commandOrder(
  keys: readonly { key: string; label: string }[],
  history: MxHistory,
  from: number,
): Map<string, number> {
  const sorted = [...keys].sort(
    (a, b) =>
      (history.counts[b.key] ?? 0) - (history.counts[a.key] ?? 0) ||
      a.label.length - b.label.length ||
      a.label.localeCompare(b.label),
  );
  return new Map(sorted.map((entry, index) => [entry.key, from + index]));
}

/** What a place entry is: a workspace, a tab of the shown workspace, or an agent. */
export type PlaceKind = "workspace" | "tab" | "agent";

/** A place a picker lists (commands/places.web.ts builds them from the app's stores). */
export interface PlaceEntry extends PickerItem {
  kind: "place";
  place: PlaceKind;
  /** Project, branch and host for a workspace; the kind for a tab; the workspace for an agent. */
  detail: string | null;
  /** The workspace's status as its sidebar dot shows it; null when there is nothing to say. */
  status: { bucket: string; label: string } | null;
  /** Goes there, as a click on its sidebar row or tab does. */
  run(): void;
}
