// YPaseo fork: see YPASEO.md. Presses on `say:` links in the native text view, which reports only the
// URL. Pressing speaks slowly, and holding marks the text to be asked about. Web links have their
// own button.
import { useCallback, useMemo } from "react";
import type { LinkPressEvent } from "react-native-enriched-markdown";
import { isWeb } from "@/constants/platform";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useToast } from "@/contexts/toast-api-context";
import { isSayUrl, nativeSayTargets, parseSayUrl, withAskedSayLinks } from "./say-link";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { speakWithToast, usePreparedSpeech } from "./use-speech";
import { isAskedAlone, useAskedIn, useToggleWordQuestion } from "./word-question";

type LongPress = (event: { url: string }) => void;

function useSayLinksInText(
  markdown: string,
  onLinkPress: ((event: LinkPressEvent) => void) | undefined,
  onLinkLongPress: LongPress | undefined,
) {
  const toast = useToast();
  const { serverId, agentId } = useAssistantFileLinkEnvironment();
  usePreparedSpeech(useCallback(() => nativeSayTargets(markdown), [markdown]));
  const toggleMark = useToggleWordQuestion();
  const asked = useAskedIn(markdown.includes("](say:"));
  const press = useStableEvent((event: LinkPressEvent) => {
    if (!isSayUrl(event.url)) {
      onLinkPress?.(event);
      return;
    }
    const link = parseSayUrl(event.url);
    if (!link?.label) return;
    const { label: text, language } = link;
    void speakWithToast({ text, language, speed: "slow", serverId, agentId }, toast);
  });
  const longPress = useStableEvent((event: { url: string }) => {
    if (isSayUrl(event.url)) toggleMark(parseSayUrl(event.url)?.label ?? "", null);
    else onLinkLongPress?.(event);
  });
  const shown = useMemo(
    () => withAskedSayLinks(markdown, (text) => isAskedAlone(asked, text)),
    [asked, markdown],
  );
  return useMemo(
    () => ({ onLinkPress: press, onLinkLongPress: longPress, markdown: shown }),
    [press, longPress, shown],
  );
}

export const useNativeSayLinks: (
  ...text: Parameters<typeof useSayLinksInText>
) => ReturnType<typeof useSayLinksInText> | null = isWeb ? () => null : useSayLinksInText;
