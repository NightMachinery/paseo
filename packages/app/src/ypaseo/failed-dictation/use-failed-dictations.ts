// YPaseo fork: see YPASEO.md. Which failed dictations the message holds, and the question before
// it is sent without them.
import { useCallback, useState } from "react";
import { confirmDialog } from "@/utils/confirm-dialog";
import { failedDictationTokens, removeFailedDictations } from "./token";

const keysIn = (text: string) =>
  [...new Set(failedDictationTokens(text).map(({ key }) => key))].join(" ");

/** `follow` is told every new text; the box itself does not render again for one. */
export function useFailedDictationKeys(initialText: string) {
  const [keys, setKeys] = useState(() => keysIn(initialText));
  const follow = useCallback((text: string) => setKeys(keysIn(text)), []);
  return { keys, follow };
}

interface SendContext {
  text: string;
  /** Attachments, or whatever else makes a message without text worth sending. */
  hasMore: boolean;
  send: (text: string) => void;
  keepEditing: () => void;
  notify: (message: string) => void;
}

/** Sends at once, or asks first when a dictation in the text has no words yet. */
export function sendWithoutFailedDictations(context: SendContext): void {
  const { text, hasMore, send, keepEditing, notify } = context;
  const count = failedDictationTokens(text).length;
  if (count === 0) {
    send(text);
    return;
  }
  const rest = removeFailedDictations(text);
  if (!rest.trim() && !hasMore) {
    notify("The dictation failed, so there is nothing to send yet. Try it again below the text.");
    return;
  }
  const [what, their, them] =
    count === 1 ? ["A dictation", "Its", "it"] : [`${count} dictations`, "Their", "them"];
  void confirmDialog({
    title: `${what} in this message failed`,
    message: `${their} words are missing. Send without ${them}? The audio stays under Settings, Voice.`,
    confirmLabel: `Send without ${them}`,
    cancelLabel: "Keep editing",
  }).then((confirmed) => (confirmed ? send(rest) : keepEditing()));
}
