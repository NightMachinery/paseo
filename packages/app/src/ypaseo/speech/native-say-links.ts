// YPaseo fork: see YPASEO.md. Presses on `say:` links in the native text view, which reports only the
// URL. Pressing speaks slowly, and a long press at natural speed. Web links have their own button.
import { useCallback, useMemo } from "react";
import type { LinkPressEvent } from "react-native-enriched-markdown";
import { isWeb } from "@/constants/platform";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useToast } from "@/contexts/toast-api-context";
import { isSayUrl, nativeSayTargets, parseSayUrl } from "./say-link";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { speakWithToast, usePreparedSpeech } from "./use-speech";
import type { SpeechSpeed } from "./types";

type LongPress = (event: { url: string }) => void;

export function useNativeSayLinks(
  markdown: string,
  onLinkPress: ((event: LinkPressEvent) => void) | undefined,
  onLinkLongPress: LongPress | undefined,
) {
  const toast = useToast();
  const { serverId } = useAssistantFileLinkEnvironment();
  usePreparedSpeech(useCallback(() => (isWeb ? [] : nativeSayTargets(markdown)), [markdown]));
  /** True when the link was a `say:` link, spoken or not. */
  const say = (url: string, speed: SpeechSpeed): boolean => {
    if (!isSayUrl(url)) return false;
    const link = parseSayUrl(url);
    if (link?.label) {
      const { label: text, language } = link;
      void speakWithToast({ text, language, speed, serverId }, toast);
    }
    return true;
  };
  const press = useStableEvent((event: LinkPressEvent) => {
    if (!say(event.url, "slow")) onLinkPress?.(event);
  });
  const longPress = useStableEvent((event: { url: string }) => {
    if (!say(event.url, "natural")) onLinkLongPress?.(event);
  });
  return useMemo(
    () => (isWeb ? null : { onLinkPress: press, onLinkLongPress: longPress }),
    [press, longPress],
  );
}
