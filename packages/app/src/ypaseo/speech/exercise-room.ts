// YPaseo fork: see YPASEO.md. On a phone the open keyboard lifts the whole chat, so the exercise the
// reader writes in can end up above the screen. How far the chat has to come down again.

const GAP = 8;
/** The header fades out below its edge. */
const FADE = 32;

export interface ExercisePlace {
  /** In the chat's list, whose top is 0: the exercise, and the lower end of its box. */
  top: number;
  bottom: number;
  boxBottom: number;
  listHeight: number;
  /** What the header covers at rest, and what the keyboard lifts off the screen. */
  header: number;
  keyboard: number;
}

/**
 * `lower` undoes a part of the keyboard's lift; it never needs more than all of it. `scroll` is for
 * an exercise that was below the screen. The whole exercise, else (not `fits`) its box with what
 * there is room for above.
 */
export function roomFor(place: ExercisePlace): { lower: number; scroll: number; fits: boolean } {
  const { listHeight, header, keyboard } = place;
  const firstVisible = header + keyboard + FADE;
  const space = listHeight - GAP - firstVisible;
  const fits = place.bottom - place.top <= space;
  const bottom = fits ? place.bottom : place.boxBottom;
  const top = Math.max(place.top, bottom - space);
  const lower = Math.min(Math.max(firstVisible - top, 0), keyboard);
  const below = bottom - (listHeight - GAP - lower);
  return { lower, scroll: Math.max(below, 0), fits };
}
