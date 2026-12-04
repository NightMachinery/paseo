// YPaseo fork: see YPASEO.md. A chord as keycaps, one per stroke ("SPC" "b" "p").
import { Fragment } from "react";

export function Chord({ keys, spaced = false }: { keys: string; spaced?: boolean }) {
  const strokes = keys.split(" ");
  // A stroke can repeat ("g g"), so each keycap is keyed by the sequence up to it.
  const caps = strokes.map((stroke, at) => ({ stroke, id: strokes.slice(0, at + 1).join(" ") }));
  return (
    <span className="ev-chord">
      {caps.map((cap, at) => (
        // `spaced` adds a space between the caps to the text only (a flex container does not draw
        // whitespace), so the chord reads "SPC b" when copied, read aloud or matched in a test.
        <Fragment key={cap.id}>
          {spaced && at > 0 ? " " : null}
          <kbd className="ev-kbd">{cap.stroke}</kbd>
        </Fragment>
      ))}
    </span>
  );
}
