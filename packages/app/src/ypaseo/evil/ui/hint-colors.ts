// YPaseo fork: see YPASEO.md. Resolve once when the theme stylesheet changes.
import { HINT_FAMILIES, type HintFamily } from "../commands/hint-family";
import type { EvilThemeTokens } from "./evil-css";

export type RGB = [number, number, number];
type Surface = Pick<EvilThemeTokens, "base" | "text" | "muted">;
const black: RGB = [0, 0, 0];
const white: RGB = [255, 255, 255];

function rgb(hex: string): RGB {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

export function mix(a: RGB, b: RGB, amount: number): RGB {
  const channel = (i: number) => Math.round(a[i] + (b[i] - a[i]) * amount);
  return [channel(0), channel(1), channel(2)];
}

export function luminance(color: RGB): number {
  const [r, g, b] = color.map((byte) => {
    const v = byte / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// HSV hues 217, 273, 163, 41 and 2, at S/V 160/255 (light), 228/154 (dark).
const accents: Record<Exclude<HintFamily, "general">, [RGB, RGB]> = {
  navigate: [
    [95, 156, 255],
    [16, 69, 154],
  ],
  compose: [
    [183, 95, 255],
    [92, 16, 154],
  ],
  media: [
    [95, 255, 210],
    [16, 154, 115],
  ],
  menu: [
    [255, 204, 95],
    [154, 110, 16],
  ],
  close: [
    [255, 100, 95],
    [154, 21, 16],
  ],
  destructive: [
    [255, 100, 95],
    [154, 21, 16],
  ],
};

export function hintColors(tokens: Surface, family: HintFamily) {
  const bg = rgb(tokens.base);
  let ink = rgb(tokens.text);
  const lightInk = luminance(ink) > luminance(bg);
  const pole = lightInk ? white : black;
  const other = lightInk ? black : white;
  const [r, g, b] = rgb(tokens.muted);
  const gray = Math.round((11 * r + 16 * g + 5 * b) / 32);
  const base =
    family === "general" ? mix(bg, [gray, gray, gray], 0.28) : accents[family][lightInk ? 1 : 0];
  let fill = base;
  // Source-over is monotone in each channel. The backdrop nearest the
  // ink's pole gives the worst contrast, even over photos and split panes.
  function contrast(color: RGB) {
    const near = luminance(mix(pole, fill, 0.8)) + 0.05;
    const value = luminance(color) + 0.05;
    return lightInk ? value / near : near / value;
  }
  if (contrast(ink) < 4.7) ink = pole;
  for (let i = 1; i <= 100 && contrast(ink) < 4.7; i++) fill = mix(base, other, i / 100);
  let prefix = ink;
  for (let i = 18; i >= 0; i--) {
    prefix = mix(ink, fill, i / 100);
    if (contrast(prefix) >= 4.7) break;
  }
  const original = mix(base, ink, 0.66);
  let edge = original;
  for (let i = 1; i <= 100 && contrast(edge) < 3.1; i++) edge = mix(original, ink, i / 100);
  return { fill, ink, prefix, edge, outline: other };
}

export function hintColorCss(tokens: Surface): string {
  return HINT_FAMILIES.map((family) => {
    const { fill, ink, prefix, edge, outline } = hintColors(tokens, family);
    return `.ev-hints [data-family="${family}"]{--ev-hint-fill:rgba(${fill},.8);--ev-hint-ink:rgb(${ink});--ev-hint-prefix:rgb(${prefix});--ev-hint-edge:rgb(${edge});--ev-hint-outline:rgb(${outline})}`;
  }).join("\n");
}
