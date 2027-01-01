// YPaseo fork: see YPASEO.md (comments on images). How far the content of a ZoomableViewport is
// enlarged: a number in a browser, and a value that changes without a render on a phone.
import { createContext } from "react";
import type { SharedValue } from "react-native-reanimated";

export const ContentScaleContext = createContext<SharedValue<number> | number>(1);
