// YPaseo fork: see YPASEO.md. A growing word can wrap under the next tap.
const DELAY = 700;
type Control = number | "main" | "text" | "slow" | "natural" | "grammar";
interface Place {
  pageX: number;
  pageY: number;
}

export function cardPressGuard(now: () => number = Date.now) {
  let last: { control: Control; at: number; place: Place | null } | undefined;
  let mainUntil = 0;
  return (control: Control, { pageX, pageY }: Place, changesMain = false) => {
    const at = now();
    if (control === "main" && at < mainUntil) return false;
    // The modal keys dispatch a click at (0, 0), without a pointer.
    const place = pageX || pageY ? { pageX, pageY } : null;
    if (
      last?.place &&
      place &&
      last.control !== control &&
      at - last.at < DELAY &&
      Math.hypot(last.place.pageX - pageX, last.place.pageY - pageY) <= 24
    )
      return false;
    last = { control, at, place };
    if (changesMain) mainUntil = at + DELAY;
    return true;
  };
}
