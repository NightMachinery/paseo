// YPaseo fork: see YPASEO.md (comments on images). See unscaled.tsx.
import { useContext, useMemo, type CSSProperties, type ReactNode } from "react";
import { ContentScaleContext } from "./content-scale";
import type { ViewportPoint } from "./geometry";

export function UnscaledAt({
  place,
  size,
  children,
}: {
  place: ViewportPoint;
  size: number;
  children: ReactNode;
}) {
  const scale = useContext(ContentScaleContext);
  const style = useMemo<CSSProperties>(
    () => ({
      position: "absolute",
      left: `${place.x * 100}%`,
      top: `${place.y * 100}%`,
      width: size,
      height: size,
      marginLeft: -size / 2,
      marginTop: -size / 2,
      transform: `scale(${1 / (typeof scale === "number" ? scale : 1)})`,
      pointerEvents: "none",
    }),
    [place.x, place.y, scale, size],
  );
  return <div style={style}>{children}</div>;
}
