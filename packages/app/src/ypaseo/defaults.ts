// YPaseo fork: see YPASEO.md (defaults file). What an installer set for this desktop app in
// ~/.config/ypaseo/defaults.json. Anything the user chooses in the app wins over it.
import { z } from "zod";
import { getDesktopHost } from "@/desktop/host";

const schema = z.object({
  modalKeys: z.boolean().optional(),
  setupDone: z.boolean().optional(),
});
type YpaseoDefaults = z.infer<typeof schema>;

export function parseDefaults(argument: string | undefined): YpaseoDefaults {
  if (!argument) return {};
  try {
    return schema.parse(JSON.parse(decodeURIComponent(argument)));
  } catch {
    return {};
  }
}

let defaults: YpaseoDefaults | null = null;

export function getYpaseoDefaults(): YpaseoDefaults {
  defaults ??= parseDefaults(getDesktopHost()?.ypaseoDefaults);
  return defaults;
}
