// YPaseo fork: see YPASEO.md (workspace starters). What was asked for outside the New workspace
// screen, for the screen to take when it is open: an item, by the keyboard command, or a starter's
// list, by a link.
import { create } from "zustand";
import type { StarterChoice } from "./starters";

interface StarterRequest {
  choice: StarterChoice | null;
  /** The id of the starter whose list is to be shown. */
  list: string | null;
}

export const useStarterRequest = create<StarterRequest>(() => ({ choice: null, list: null }));
