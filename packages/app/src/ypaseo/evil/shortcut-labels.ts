// YPaseo fork: see YPASEO.md. Evil, the modal key layer, is web and desktop only; on native
// Paseo's key labels are always stock. The web side is shortcut-labels.web.ts.
import type { ShortcutKey } from "@/utils/format-shortcut";

export function ypaseoEvilShortcutKeys(
  _actionId: string,
  stock: ShortcutKey[][] | null,
  _platform: { isMac: boolean },
): ShortcutKey[][] | null {
  return stock;
}
