// YPaseo fork: see YPASEO.md. Paseo's key labels (tooltips, the shortcuts dialog, the command
// center) are memoized on the user's shortcut overrides, which come from one react-query entry.
// When modal keys turn on or off, or another evil keymap comes into force, the labels change
// (shortcut-labels.web.ts) while the overrides do not. So this hands that entry a fresh copy of
// the same overrides: every label recomputes, and nothing is written to storage. It is the one
// way to reach those memos without more upstream lines.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { subscribeEvilLabels } from "../shortcut-labels.web";

/** The query key of hooks/use-keyboard-shortcut-overrides.ts. */
const OVERRIDES_QUERY_KEY = ["keyboard-shortcut-overrides"];

/**
 * The same overrides in a new object. react-query keeps the old object when the new one is a
 * deep-equal plain object (structural sharing), which would leave every memo as it is; an object
 * whose prototype is not Object.prototype is not compared, so it goes through. It reads the same
 * to every consumer (own keys, JSON).
 */
function freshCopy(current: unknown): unknown {
  if (typeof current !== "object" || current === null) {
    return current;
  }
  const copy: object = Object.create(Object.create(Object.prototype));
  return Object.assign(copy, current);
}

/** Keeps stock key labels current with evil; `active`: modal keys run here. */
export function useEvilStockLabelRefresh(active: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    function refresh(): void {
      queryClient.setQueryData(OVERRIDES_QUERY_KEY, freshCopy);
    }
    refresh();
    return subscribeEvilLabels(refresh);
  }, [active, queryClient]);
}
