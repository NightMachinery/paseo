// YPaseo fork: see YPASEO.md. Evil, the modal key layer, is web and desktop only; on native the
// stock pipeline's hook does nothing.
import type { KeyboardSourceInput } from "@/keyboard/internal/sources/contract";

export function ypaseoEvilKeyDown(_input: KeyboardSourceInput): boolean {
  return false;
}

export function ypaseoEvilClaimKeyDown(_event: KeyboardSourceInput["event"]): boolean {
  return false;
}

export function ypaseoEvilStockChord(_pending: boolean): void {}

export function withYpaseoEvilWebviewKeys<Policy>(policy: Policy): Policy {
  return policy;
}
