// YPaseo fork: see YPASEO.md. State of evil's navigation surfaces: the list cursor (which list,
// which row by key) and the open link hints. Kept out of components so the React Compiler cannot
// cache it; the cursor ring and the hint tags render from here.

import { create } from "zustand";

/** The lists evil keeps a cursor in. */
export type EvilListId = "sidebar" | "tree" | "changes";

export interface EvilListCursor {
  list: EvilListId;
  key: string;
  /** Where the row was last seen, for when its key leaves the list. */
  index: number;
}

export interface EvilHintMark {
  label: string;
  /** The tag's top-left corner, in viewport pixels. */
  x: number;
  y: number;
}

export interface EvilHintsState {
  typed: string;
  marks: readonly EvilHintMark[];
}

export interface EvilNavState {
  cursor: EvilListCursor | null;
  hints: EvilHintsState | null;
}

export const useEvilNavStore = create<EvilNavState>()(() => ({ cursor: null, hints: null }));
