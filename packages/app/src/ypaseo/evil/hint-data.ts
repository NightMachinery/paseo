// YPaseo fork: see YPASEO.md. React Native Web exposes these as data-ypaseo-hint.
import type { HintFamily } from "./commands/hint-family";

const markers = {
  navigate: { ypaseoHint: "navigate" },
  compose: { ypaseoHint: "compose" },
  media: { ypaseoHint: "media" },
  menu: { ypaseoHint: "menu" },
  destructive: { ypaseoHint: "destructive" },
  close: { ypaseoHint: "close" },
} satisfies Partial<Record<HintFamily, { ypaseoHint: HintFamily }>>;

type DataSet = Record<string, string | number | boolean | undefined>;
export function hintData(family: keyof typeof markers | undefined, existing?: DataSet) {
  if (!family) return existing;
  return existing ? { ...existing, ...markers[family] } : markers[family];
}
