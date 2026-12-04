import { getDesktopHost } from "@/desktop/host";
import { getResidentBrowserWebview } from "@/desktop/browser/resident-webviews";
import { setCommandCenterFocusRestoreElement } from "@/utils/command-center-focus-restore";
import { withYpaseoEvilWebviewKeys } from "@/ypaseo/evil/key-hook";
import { buildBrowserKeyboardPolicy, attachElectronBrowserSource } from "./electron-browser";
import { attachDomKeyboardSource } from "./dom.web";
import type { KeyboardSourceHandlers } from "./contract";
export function attachKeyboardSources(handlers: KeyboardSourceHandlers): () => void {
  const detachDom = attachDomKeyboardSource(handlers);
  const host = getDesktopHost();
  const subscribeGuest = host?.events?.on;
  const detachGuest = subscribeGuest
    ? attachElectronBrowserSource(
        {
          subscribe: (handler) => subscribeGuest("browser-shortcut-input", handler),
          captureFocusRestore: (browserId) =>
            setCommandCenterFocusRestoreElement(getResidentBrowserWebview(browserId)),
        },
        handlers,
      )
    : () => {};
  return () => {
    detachDom();
    detachGuest();
  };
}
export function publishKeyboardPolicy(input: import("./contract").KeyboardPolicyInput): void {
  const policy = input.enabled
    ? buildBrowserKeyboardPolicy(input)
    : { menuPrefixes: [], prefixes: [] };
  // YPaseo fork: see YPASEO.md. Evil's raw-surface exit chord must reach the app from a page.
  void getDesktopHost()?.browser?.setShortcutPolicy?.(withYpaseoEvilWebviewKeys(policy));
}
