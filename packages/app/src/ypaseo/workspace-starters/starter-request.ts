// YPaseo fork: see YPASEO.md (workspace starters). A choice made outside the New workspace screen,
// by the keyboard command, for the screen to take when it is open.
import { create } from "zustand";
import type { StarterChoice } from "./starters";

export const useStarterRequest = create<{ choice: StarterChoice | null }>(() => ({ choice: null }));
