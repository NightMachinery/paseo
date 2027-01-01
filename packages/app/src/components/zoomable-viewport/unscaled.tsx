// YPaseo fork: see YPASEO.md (comments on images). A place in the content of a ZoomableViewport
// whose own size stays the same while the content is enlarged.
import { useContext, useMemo, type ReactNode } from "react";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { ContentScaleContext } from "./content-scale";
import type { ViewportPoint } from "./geometry";

export function UnscaledAt({
  place,
  size,
  children,
}: {
  /** In parts of the content's size. */
  place: ViewportPoint;
  size: number;
  children: ReactNode;
}) {
  const scale = useContext(ContentScaleContext);
  const unscaled = useAnimatedStyle(() => ({
    transform: [{ scale: 1 / (typeof scale === "number" ? scale : scale.value) }],
  }));
  const style = useMemo(
    () => [
      {
        position: "absolute" as const,
        left: `${place.x * 100}%` as const,
        top: `${place.y * 100}%` as const,
        width: size,
        height: size,
        marginLeft: -size / 2,
        marginTop: -size / 2,
      },
      unscaled,
    ],
    [place.x, place.y, size, unscaled],
  );
  return (
    <Animated.View pointerEvents="none" style={style}>
      {children}
    </Animated.View>
  );
}
