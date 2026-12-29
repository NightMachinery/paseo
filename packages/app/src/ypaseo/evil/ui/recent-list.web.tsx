// YPaseo fork: see YPASEO.md. The recent places, while Cmd stays down after Cmd+N or Cmd+M: newest
// first, the marked one in the middle as long as there is more list on both sides. It takes no
// focus and no keys: commands/recent-places.web.ts moves the mark and goes there.
import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { commandKeys } from "../commands/help";
import { workspacePlaces } from "../commands/places.web";
import {
  RECENT_ROW_ATTRIBUTE,
  tabName,
  useRecentList,
  workspaceName,
} from "../commands/recent-places.web";
import { WORKSPACE_KEY, type PlaceEntry } from "../commands/picker-order";
import type { RecentCycle, RecentPlace } from "../commands/recent";
import { Chord } from "./keycaps.web";
import { useKeymapInForce } from "./keymap-in-force.web";

const TEXT = {
  title: "Recent places",
  older: "older",
  newer: "newer",
  go: "Let go of ⌘ to go there",
  back: "back to where you were",
} as const;

function Row({
  place,
  workspace,
  index,
  active,
}: {
  place: RecentPlace;
  workspace: PlaceEntry | undefined;
  index: number;
  active: boolean;
}) {
  const name = workspaceName(place);
  const tab = tabName(place);
  const detail = [tab === name ? null : tab, workspace?.detail].filter(Boolean).join(" · ");
  const status = workspace?.status;
  return (
    <div
      className="ev-pal-row"
      role="option"
      aria-selected={active}
      data-active={active}
      data-testid="ypaseo-evil-recent-row"
      {...{ [RECENT_ROW_ATTRIBUTE]: index }}
    >
      <span className="ev-pal-main">
        <span className="ev-pal-label">{name}</span>
        {detail ? (
          <span className="ev-pal-meta">
            <span className="ev-pal-detail">{detail}</span>
          </span>
        ) : null}
      </span>
      {status ? (
        <span className="ev-pal-status" data-bucket={status.bucket}>
          {status.label}
        </span>
      ) : null}
    </div>
  );
}

/** The key with Cmd, which is the one that is down. */
function useHeldKey(command: string): string | undefined {
  const keymap = useKeymapInForce();
  return commandKeys(keymap, command).find(({ keys }) => keys.startsWith("s-"))?.keys;
}

function List({ cycle }: { cycle: RecentCycle }) {
  const { order, at } = cycle;
  const list = useRef<HTMLDivElement>(null);
  const older = useHeldKey("recent-older");
  const newer = useHeldKey("recent-newer");
  const workspaces = useMemo(
    () => new Map(workspacePlaces({ sayCurrent: false }).map((entry) => [entry.key, entry])),
    // Read when the list opens; it is up for a moment only.
    [],
  );
  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "center" });
  }, [at]);
  return (
    <div className="ev-scrim" role="presentation" data-ypaseo-evil-placement="center">
      <div className="ev-palette" data-testid="ypaseo-evil-recent">
        <div className="ev-pal-head">
          <span className="ev-pal-prompt">{TEXT.title}</span>
          <span className="ev-pal-main" />
          <span className="ev-pal-count">
            {at + 1}/{order.length}
          </span>
        </div>
        <div ref={list} className="ev-pal-list" role="listbox" aria-label={TEXT.title}>
          {order.map((place, index) => (
            <Row
              key={`${place.serverId}:${place.workspaceId}:${place.tabId}`}
              place={place}
              workspace={workspaces.get(`${WORKSPACE_KEY}${place.serverId}:${place.workspaceId}`)}
              index={index}
              active={index === at}
            />
          ))}
        </div>
        <div className="ev-pal-foot">
          {older ? (
            <span>
              <Chord keys={older} /> {TEXT.older}
            </span>
          ) : null}
          {newer ? (
            <span>
              <Chord keys={newer} /> {TEXT.newer}
            </span>
          ) : null}
          <span>{TEXT.go}</span>
          <span>
            <Chord keys="ESC" /> {TEXT.back}
          </span>
        </div>
      </div>
    </div>
  );
}

export function EvilRecentList() {
  const cycle = useRecentList((state) => state.cycle);
  return cycle ? createPortal(<List cycle={cycle} />, document.body) : null;
}
