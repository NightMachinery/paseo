// YPaseo fork: see YPASEO.md. Decides, for one piece of Markdown, which of its pictures may load.
import { createContext, useMemo, useState } from "react";
import { isRemoteSource, remotePicture, type HeldPicture } from "./remote-picture";
import { usePictureSettings, useTappedPictures } from "./settings";

/** What the renderers may show. Without one, nothing from the internet is. */
export interface ShownPictures {
  held: ReadonlyMap<string, HeldPicture>;
  /** Addresses the last step before a request lets through; "any" where taps are not needed. */
  allowed: ReadonlySet<string> | "any";
}
const NONE: ShownPictures = { held: new Map(), allowed: new Set() };
export const ShownPicturesContext = createContext<ShownPictures>(NONE);

/** Read by the native image loaders (RemotePictureGate) and never sent. */
const ALLOWED_PICTURES_HEADER = "x-ypaseo-allowed-pictures";

export function useRemotePictures(needsTap: boolean) {
  const loadByThemselves = usePictureSettings((state) => state.loadByThemselves);
  const taps = useTappedPictures((state) => state.taps);
  // Agents cannot know it, so a placeholder they write themselves matches no picture.
  const [secret] = useState(() => `${randomPart()}${randomPart()}`);
  const isHeldBack = needsTap && !loadByThemselves;
  const tapsOn = (source: string) => taps.get(remotePicture(source)?.address ?? "") ?? 0;
  const tappedUrlOf = (source: string) =>
    isHeldBack && tapsOn(source) > 0 ? remotePicture(source)?.address : undefined;
  return {
    isHeldBack,
    tapsOn,
    tappedUrlOf,
    /** The address a source may be shown from right now. */
    urlOf(source: string): string | undefined {
      if (isHeldBack && isRemoteSource(source)) return tappedUrlOf(source);
      return /^(https?:|data:|blob:)/i.test(source) ? source : undefined;
    },
    /** The placeholder of the picture at `index`, unless it is shown or can never be. */
    hold(source: string, alt: string, index: number, cannotLoad: boolean) {
      const picture = isHeldBack ? remotePicture(source) : null;
      const failed = tapsOn(source) > 0 && cannotLoad;
      if (!picture || (tapsOn(source) > 0 && !failed)) return undefined;
      return { ...picture, id: `${secret}-${index}`, alt, failed } satisfies HeldPicture;
    },
  };
}

const randomPart = () => Math.random().toString(36).slice(2);

/** Keeps its identity while nothing in it changes, for the context and the native view. */
export function useShownPictures(
  held: readonly HeldPicture[],
  urls: Iterable<string>,
  isHeldBack: boolean,
) {
  const key = isHeldBack ? JSON.stringify([held, [...urls]]) : null;
  return useMemo(() => {
    if (key === null) {
      return { pictures: { ...NONE, allowed: "any" } satisfies ShownPictures, headers: undefined };
    }
    const [pictures, allowed] = JSON.parse(key) as [HeldPicture[], string[]];
    return {
      pictures: {
        held: new Map(pictures.map((picture) => [picture.id, picture])),
        allowed: new Set(allowed),
      } satisfies ShownPictures,
      headers: { [ALLOWED_PICTURES_HEADER]: allowed.filter(isRemoteSource).join("\n") },
    };
  }, [key]);
}
