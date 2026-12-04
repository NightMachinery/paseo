// YPaseo fork: see YPASEO.md. A chord as keycaps, one per stroke ("SPC" "b" "p").
export function Chord({ keys }: { keys: string }) {
  const strokes = keys.split(" ");
  // A stroke can repeat ("g g"), so each keycap is keyed by the sequence up to it.
  const caps = strokes.map((stroke, at) => ({ stroke, id: strokes.slice(0, at + 1).join(" ") }));
  return (
    <span className="ev-chord">
      {caps.map((cap) => (
        <kbd className="ev-kbd" key={cap.id}>
          {cap.stroke}
        </kbd>
      ))}
    </span>
  );
}
