// YPaseo fork: see YPASEO.md (comments on images). An open image that can be commented on. What is
// written goes into the chat's message box at once, so closing the image in any way keeps it.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { View } from "react-native";
import { MessageSquarePlus } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import type { AttachmentMetadata } from "@/attachments/types";
import { ZoomableImage } from "@/components/zoomable-viewport/image";
import type { ZoomableViewportAction } from "@/components/zoomable-viewport/types";
import { isWeb } from "@/constants/platform";
import { useKeyboardActionHandler } from "@/hooks/use-keyboard-action-handler";
import { useStableEvent } from "@/hooks/use-stable-event";
import type { KeyboardActionDefinition } from "@/keyboard/keyboard-action-dispatcher";
import {
  openComment,
  pressImage,
  removeComment,
  startEdit,
  textOf,
  WHOLE,
  writeText,
  writtenIn,
  type CommentEdit,
  type ImagePress,
} from "./edit";
import { KeyboardRoom } from "./keyboard-room";
import { Marks } from "./mark";
import { CommentCaption, CommentPanel } from "./panel";
import { storeShownImage } from "./store-shown-image";
import type { CommentTarget } from "./target";
import { COMMENT_TEXT } from "./text";
import { useCommentDictation } from "./use-comment-dictation";

type ShownImage = Omit<
  Parameters<typeof ZoomableImage>[0],
  "onPressContent" | "keptPlace" | "overlay"
>;

const DICTATION_ACTIONS = [
  "message-input.dictation-toggle",
  "message-input.dictation-cancel",
] as const;
/** Before the message box's own. */
const OVER_MESSAGE_BOX = 1000;

interface CommentableImageProps {
  target: CommentTarget;
  /** This device's copy of the image; null for one shown straight from its address. */
  stored: AttachmentMetadata | null;
  /** The file or address the chat shows it from. */
  from?: string;
  onClose: () => void;
  /** Leaves what is open in here; false when nothing is. */
  leaveRef: RefObject<(() => boolean) | null>;
  image: ShownImage;
}

export function CommentableImage({
  target,
  stored,
  from,
  onClose,
  leaveRef,
  image,
}: CommentableImageProps) {
  const [edit, setEdit] = useState(() => startEdit(stored ? target.read(stored) : undefined));
  const { save, problem } = useSaving({ target, stored, uri: image.uri, edit, from });
  const change = useStableEvent((update: (before: CommentEdit) => CommentEdit) => {
    const next = update(edit);
    setEdit(next);
    save(next);
  });
  const onWords = useStableEvent((comment: string, words: string) =>
    change((before) => {
      const text = textOf(before, comment).trimEnd();
      return writeText(before, comment, text ? `${text} ${words}` : words);
    }),
  );
  const dictation = useCommentDictation(target.serverId, onWords);

  const press = useStableEvent((at: ImagePress) => change((before) => pressImage(before, at)));
  const open = useStableEvent((comment: string) =>
    change((before) => openComment(before, comment)),
  );
  const openWhole = useCallback(() => open(WHOLE), [open]);
  const write = useStableEvent((text: string) =>
    change((before) => (before.open ? writeText(before, before.open, text) : before)),
  );
  const remove = useStableEvent(() =>
    change((before) => (before.open ? removeComment(before, before.open) : before)),
  );
  const leave = useStableEvent(() => {
    if (edit.open === null) return false;
    if (dictation.isRecordingActive()) dictation.cancel();
    else change((before) => openComment(before, null));
    return true;
  });
  const done = useStableEvent(() => {
    onClose();
    // On a phone this would bring the keyboard up again.
    if (isWeb) target.focusMessage();
  });
  useEffect(() => {
    leaveRef.current = leave;
    return () => {
      leaveRef.current = null;
    };
  }, [leave, leaveRef]);

  const onDictationKey = useStableEvent(({ id }: KeyboardActionDefinition) => {
    if (id === "message-input.dictation-cancel") {
      if (!dictation.isRecordingActive()) return false;
      dictation.cancel();
    } else if (dictation.isRecordingActive()) {
      dictation.stop();
    } else if (dictation.isAvailable && !dictation.isProcessing) {
      const comment = edit.open ?? WHOLE;
      open(comment);
      dictation.start(comment);
    }
    return true;
  });
  useKeyboardActionHandler({
    handlerId: "image-comment-dictation",
    actions: DICTATION_ACTIONS,
    enabled: true,
    priority: OVER_MESSAGE_BOX,
    handle: onDictationKey,
  });

  const { actions: given } = image;
  const actions = useMemo<ZoomableViewportAction[]>(
    () => [
      {
        icon: MessageSquarePlus,
        label: COMMENT_TEXT.comment,
        onPress: openWhole,
        testID: "image-comment-whole",
      },
      ...(given ?? []),
    ],
    [given, openWhole],
  );
  const written = writtenIn(edit, from);
  const sent = target.inChat ? stored?.comments : undefined;
  const openMark = edit.marks.find((mark) => mark.id === edit.open) ?? null;
  const marks = written || edit.marks.length > 0 ? edit.marks : (sent?.marks ?? edit.marks);
  const overlay = useMemo(() => <Marks marks={marks} open={edit.open} />, [edit.open, marks]);

  return (
    <View style={styles.root}>
      <ZoomableImage
        {...image}
        actions={actions}
        onPressContent={press}
        keptPlace={openMark}
        overlay={overlay}
      />
      {edit.open === null ? (
        <CommentCaption written={written} sent={sent} canComment />
      ) : (
        <CommentPanel
          edit={edit}
          problem={problem}
          dictation={dictation}
          onOpen={open}
          onWrite={write}
          onRemove={remove}
          onDone={done}
        />
      )}
      <KeyboardRoom />
    </View>
  );
}

/** Puts every change into the message. An image shown from its address is copied first. */
function useSaving({
  target,
  stored,
  uri,
  edit,
  from,
}: {
  target: CommentTarget;
  stored: AttachmentMetadata | null;
  uri: string;
  edit: CommentEdit;
  from: string | undefined;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const copy = useRef<Promise<AttachmentMetadata> | AttachmentMetadata | null>(stored);
  const latest = useRef<ImageComments | null>(writtenIn(edit, from));
  const release = useRef<(() => void) | null>(null);
  useEffect(() => () => release.current?.(), []);

  const copyImage = useCallback(async () => {
    const pending = storeShownImage(uri);
    copy.current = pending;
    try {
      const image = await pending;
      copy.current = image;
      release.current = retainAttachmentForGarbageCollection(image.id);
      if (latest.current) target.write(image, latest.current);
    } catch {
      copy.current = null;
      setProblem(COMMENT_TEXT.notStored);
    }
  }, [target, uri]);

  const save = useCallback(
    (next: CommentEdit) => {
      const comments = writtenIn(next, from);
      if (JSON.stringify(comments) === JSON.stringify(latest.current)) return;
      latest.current = comments;
      if (copy.current === null) void copyImage();
      else if ("id" in copy.current) target.write(copy.current, comments);
    },
    [copyImage, from, target],
  );
  return { save, problem };
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    width: "100%",
    minHeight: 0,
    gap: theme.spacing[2],
    paddingBottom: theme.spacing[2],
  },
}));
