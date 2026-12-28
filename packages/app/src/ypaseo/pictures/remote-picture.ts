// YPaseo fork: see YPASEO.md. A picture from the internet in text an agent wrote. Its address can
// carry anything the agent read, so it is only fetched after a tap (or by itself, if the device is
// set to that). Until then a label the app wrote stands in the picture's place.

export interface RemotePicture {
  /** The address that is shown and, after a tap, loaded: one spelling for both. */
  address: string;
  host: string;
}

/** Null for anything that is not a well-formed http(s) address. */
export function remotePicture(source: string): RemotePicture | null {
  const written = source.trim();
  if (!isRemoteSource(written)) return null;
  try {
    const url = new URL(written);
    if (!/^https?:$/.test(url.protocol) || !url.host) return null;
    return {
      host: printable(url.host),
      // Markdown would read these as an escape, the end of the address or a character reference.
      address: printable(url.href)
        .replace(/[\\<>]/g, encodeURIComponent)
        .replace(/&(#?\w+);/g, "&$1%3B"),
    };
  } catch {
    return null;
  }
}

export function isRemoteSource(source: string): boolean {
  return /^\s*https?:/i.test(source);
}

/** A letter that only looks like another one must not pass for it. */
function printable(value: string): string {
  return value.replace(/[^\x21-\x7e]+/g, encodeURIComponent);
}

export interface HeldPicture extends RemotePicture {
  id: string;
  /** The agent's words, shown apart from the label. */
  alt: string;
  /** It was tapped, and did not load. */
  failed: boolean;
}

export const PICTURE_TEXT = {
  tap: "Tap to load",
  retry: "Tap to try again",
  load: "Load the picture",
  copy: "Copy the address",
  copied: "Address",
  copyFailed: "Could not copy",
} as const;

export const PICTURE_FENCE = "ypaseo-picture";
const PICTURE_SCHEME = `${PICTURE_FENCE}:`;

export function heldPictureUrl(id: string): string {
  return `${PICTURE_SCHEME}${id}`;
}

/** The id in a placeholder's link. An agent can write such a link too; its id is then unknown. */
export function heldPictureId(url: string): string | null {
  return url.startsWith(PICTURE_SCHEME) ? url.slice(PICTURE_SCHEME.length) : null;
}

export function heldPictureLabel({ host, failed }: { host: string; failed: boolean }): string {
  return failed ? `Couldn't load the picture from ${host}` : `Picture from ${host}`;
}
