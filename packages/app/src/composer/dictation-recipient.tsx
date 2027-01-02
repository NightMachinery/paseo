import { useLayoutEffect } from "react";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useComposerKeyboardScope } from "@/composer/keyboard-scope";
import { dictationStore, type DictationStore, type DictationTarget } from "@/dictation";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useSettingsCoversWorkspace } from "@/navigation/settings-presentation/covers-workspace";
import { useEnclosingPaneFocus } from "@/panels/pane-context";

/**
 * Takes the transcripts of what is dictated to this composer, and says whether the composer is in
 * front of the user: it stays mounted in a hidden tab, in a workspace the user left and beneath
 * desktop Settings. It renders nothing so that hiding a composer does not render the composer.
 */
type ComposerRecipient = Parameters<DictationStore["attachComposer"]>[1];

export function DictationRecipient({
  target,
  onTranscript,
  onFailedRecording,
  onRecording,
}: {
  /** Null while the composer takes no dictation. */
  target: DictationTarget | null;
  onTranscript: ComposerRecipient["receiveTranscript"];
  onFailedRecording?: ComposerRecipient["receiveFailedRecording"];
  onRecording?: ComposerRecipient["receiveRecording"];
}): null {
  const { isPaneFocused } = useComposerKeyboardScope();
  const isPanelActive = useRetainedPanelActive();
  const isCoveredBySettings = useSettingsCoversWorkspace();
  // A split shows several composers and only one has pane focus.
  const isSurfaceShown = useEnclosingPaneFocus()?.isWorkspaceFocused ?? isPaneFocused;
  const isOnScreen = isPanelActive && !isCoveredBySettings && isSurfaceShown;
  const receiveTranscript = useStableEvent(onTranscript);
  const receiveFailedRecording = useStableEvent(
    (...args: Parameters<NonNullable<ComposerRecipient["receiveFailedRecording"]>>) =>
      onFailedRecording?.(...args),
  );
  const receiveRecording = useStableEvent(
    (...args: Parameters<NonNullable<ComposerRecipient["receiveRecording"]>>) =>
      onRecording?.(...args),
  );
  const takesFailedRecording = onFailedRecording !== undefined;
  const takesRecording = onRecording !== undefined;
  useLayoutEffect(
    () =>
      target
        ? dictationStore.attachComposer(target, {
            isOnScreen,
            receiveTranscript,
            receiveFailedRecording: takesFailedRecording ? receiveFailedRecording : undefined,
            receiveRecording: takesRecording ? receiveRecording : undefined,
          })
        : undefined,
    [
      isOnScreen,
      takesFailedRecording,
      takesRecording,
      receiveFailedRecording,
      receiveRecording,
      receiveTranscript,
      target,
    ],
  );
  return null;
}
