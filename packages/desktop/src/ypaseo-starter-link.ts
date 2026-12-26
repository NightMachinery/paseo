// YPaseo fork: see YPASEO.md (workspace starters). `paseo://starter/<id>` opens the New workspace
// screen with that starter's list open. It never starts an item, since any web page can open a link.
import { BrowserWindow } from "electron";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

/** Tells a window to ask for the link with the command below. */
const STARTER_LINK_EVENT = "ypaseo-starter-link";
const TAKE_STARTER_LINK_COMMAND = "ypaseo_take_starter_link";

export function parseStarterLink(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "paseo:" || url.hostname !== "starter" || url.search || url.hash)
    return null;
  try {
    const id = decodeURIComponent(url.pathname.slice(1)).trim();
    return id && !id.includes("/") ? id : null;
  } catch {
    return null;
  }
}

let pending: string | null = null;

/** Keeps the newest starter link among launch arguments or urls. False when there is none. */
export function receiveStarterLink(inputs: readonly string[]): boolean {
  const ids = inputs.map(parseStarterLink).filter((id) => id !== null);
  pending = ids.at(-1) ?? pending;
  return ids.length > 0;
}

/** Brings a window to the front for the link, or opens one, which asks for the link itself. */
export async function showStarterLink(openWindow: () => Promise<void>): Promise<void> {
  const windows = BrowserWindow.getAllWindows();
  const window =
    BrowserWindow.getFocusedWindow() ?? windows.find((each) => each.isVisible()) ?? windows[0];
  if (!window) return openWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  window.webContents.send(`paseo:event:${STARTER_LINK_EVENT}`, {});
}

export function createStarterLinkCommandHandlers(): Record<string, DesktopCommandHandler> {
  return {
    [TAKE_STARTER_LINK_COMMAND]: () => {
      const id = pending;
      pending = null;
      return id;
    },
  };
}
