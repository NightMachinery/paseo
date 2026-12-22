// YPaseo fork: see YPASEO.md. Writes evil's stylesheet and its `--ev-*` theme variables. Wrapped
// with withUnistyles, so only this leaf re-renders when Paseo's theme changes.
import { withUnistyles } from "react-native-unistyles";
import { EVIL_CSS, evilThemeTokens, evilVariables, type EvilThemeTokens } from "./evil-css";
import { KEYMAP_BANNER_CSS } from "./keymap-banner-css";
import { EVIL_PALETTE_CSS } from "./palette-css";
import { hintColorCss } from "./hint-colors";
import { EVIL_NAV_CSS } from "./nav-css";

function EvilStyle({ tokens }: { tokens: EvilThemeTokens }) {
  return (
    <style data-ypaseo-evil-style="true">{`${evilVariables(tokens)}${EVIL_CSS}${KEYMAP_BANNER_CSS}${EVIL_PALETTE_CSS}${EVIL_NAV_CSS}${hintColorCss(tokens)}`}</style>
  );
}

export const ThemedEvilStyle = withUnistyles(EvilStyle, evilThemeTokens);
