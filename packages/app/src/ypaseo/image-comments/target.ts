// YPaseo fork: see YPASEO.md (comments on images). The message that comments on an open image go
// into: the one in this chat's message box.
import { useMemo, useRef } from "react";
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import type { AttachmentMetadata, UserComposerAttachment } from "@/attachments/types";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useSessionStore } from "@/stores/session-store";
import { commentsInMessage, isInMessage, putComments, withoutImage } from "./message-images";

export interface CommentTarget {
  serverId: string;
  /** The image stands in the chat, where it may have been sent with comments. */
  inChat: boolean;
  read: (image: AttachmentMetadata) => ImageComments | undefined;
  write: (image: AttachmentMetadata, comments: ImageComments | null) => void;
  focusMessage: () => void;
}

const useHostTakesComments = (serverId: string | undefined) =>
  useSessionStore((state) =>
    serverId ? state.sessions[serverId]?.serverInfo?.features?.imageComments === true : false,
  );

/** For an image in a chat. Its first comment takes it into the message; without any it leaves. */
export function useChatCommentTarget(
  serverId: string | undefined,
  agentId: string | undefined,
): CommentTarget | null {
  const takesComments = useHostTakesComments(serverId);
  return useMemo(() => {
    if (!serverId || !agentId || !takesComments) return null;
    const draftKey = buildDraftStoreKey({ serverId, agentId });
    const takenAlong = new Set<string>();
    return {
      serverId,
      inChat: true,
      read: (image) => {
        const draft = useDraftStore.getState().getDraftInput(draftKey);
        return draft && commentsInMessage(draft.attachments, image);
      },
      write: (image, comments) =>
        useDraftStore.getState().updateDraftInput({
          draftKey,
          update: (draft) => {
            if (!comments && takenAlong.has(image.id)) {
              return { ...draft, attachments: withoutImage(draft.attachments, image) };
            }
            if (!isInMessage(draft.attachments, image)) takenAlong.add(image.id);
            return { ...draft, attachments: putComments(draft.attachments, image, comments) };
          },
        }),
      focusMessage: () =>
        useDraftStore.setState(({ attachmentFocusRequestByDraftKey: requests }) => ({
          attachmentFocusRequestByDraftKey: {
            ...requests,
            [draftKey]: (requests[draftKey] ?? 0) + 1,
          },
        })),
    };
  }, [serverId, agentId, takesComments]);
}

/** For an image that is in the message box already. */
export function useMessageCommentTarget({
  serverId,
  attachments,
  change,
  focus,
}: {
  serverId: string;
  attachments: readonly UserComposerAttachment[];
  change: (update: (before: UserComposerAttachment[]) => UserComposerAttachment[]) => void;
  focus: () => void;
}): CommentTarget | null {
  const takesComments = useHostTakesComments(serverId);
  const now = useRef({ attachments, change, focus });
  now.current = { attachments, change, focus };
  return useMemo(() => {
    if (!takesComments) return null;
    return {
      serverId,
      inChat: false,
      read: (image) => commentsInMessage(now.current.attachments, image),
      write: (image, comments) =>
        now.current.change((before) => putComments(before, image, comments)),
      focusMessage: () => now.current.focus(),
    };
  }, [serverId, takesComments]);
}
