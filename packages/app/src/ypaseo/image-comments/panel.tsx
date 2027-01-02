// YPaseo fork: see YPASEO.md (comments on images). Below an open image: which comment is being
// written, its text, and the microphone.
import { useCallback, useEffect, useRef, type ComponentType } from "react";
import {
  ScrollView,
  Text,
  View,
  type NativeSyntheticEvent,
  type TextInputKeyPressEventData,
} from "react-native";
import Check from "lucide-react-native/icons/check";
import Mic from "lucide-react-native/icons/mic";
import RotateCcw from "lucide-react-native/icons/rotate-ccw";
import Square from "lucide-react-native/icons/square";
import Trash2 from "lucide-react-native/icons/trash";
import X from "lucide-react-native/icons/x";
import { StyleSheet } from "react-native-unistyles";
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { PressHighlight } from "@/components/ui/press-highlight";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { isNative, isWeb } from "@/constants/platform";
import { clock } from "@/ypaseo/speech/clock";
import { useFittingBox } from "@/ypaseo/speech/exercise-focus";
import { countOf, textOf, WHOLE, type CommentEdit } from "./edit";
import { COMMENT_TEXT } from "./text";
import type { CommentDictation } from "./use-comment-dictation";

interface CommentPanelProps {
  edit: CommentEdit;
  problem: string | null;
  dictation: CommentDictation;
  onOpen: (comment: string) => void;
  onWrite: (text: string) => void;
  onRemove: () => void;
  onDone: () => void;
}

/** What was sent with the image, or what a tap on it does. */
export function CommentCaption({
  written,
  sent,
  canComment,
}: {
  written: ImageComments | null;
  sent: ImageComments | undefined;
  canComment: boolean;
}) {
  const count = countOf(written);
  const showsSent = count === 0 && countOf(sent) > 0;
  if (!showsSent && !canComment) return null;
  return (
    <View style={styles.caption} pointerEvents="none" testID="image-comment-caption">
      {showsSent ? <SentComments comments={sent} /> : null}
      {canComment ? (
        <Text style={styles.hint}>{count > 0 ? COMMENT_TEXT.goes(count) : COMMENT_TEXT.hint}</Text>
      ) : null}
    </View>
  );
}

function SentComments({ comments }: { comments: ImageComments | undefined }) {
  return (
    <>
      <Text style={styles.hint}>{COMMENT_TEXT.sent}</Text>
      {comments?.whole ? <Text style={styles.sent}>{comments.whole}</Text> : null}
      {(comments?.marks ?? []).map(({ text }, index) => (
        // eslint-disable-next-line react/no-array-index-key -- the number is the mark's name
        <Text key={index} style={styles.sent}>{`${index + 1}. ${text}`}</Text>
      ))}
    </>
  );
}

export function CommentPanel(props: CommentPanelProps) {
  const { edit, dictation, problem, onDone, onOpen, onRemove } = props;
  const open = edit.open ?? WHOLE;
  const dictate = useCallback(() => dictation.start(open), [dictation, open]);
  const isBusy = dictation.isRecording || dictation.isProcessing;
  const shownProblem = dictation.problem ?? problem;
  return (
    <View style={styles.panel} testID="image-comment-panel">
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.choices}
      >
        <Choice id={WHOLE} label={COMMENT_TEXT.whole} isOpen={open === WHOLE} onOpen={onOpen} />
        {edit.marks.map(({ id }, index) => (
          <Choice
            key={id}
            id={id}
            label={COMMENT_TEXT.mark(index + 1)}
            isOpen={open === id}
            onOpen={onOpen}
          />
        ))}
      </ScrollView>
      <CommentField {...props} comment={open} isBusy={isBusy} />
      {shownProblem ? (
        <Text style={styles.problem} testID="image-comment-problem">
          {shownProblem}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {isBusy ? (
          <Recording dictation={dictation} />
        ) : (
          <>
            <RoundButton icon={Trash2} label={COMMENT_TEXT.remove} onPress={onRemove} />
            <View style={styles.space} />
            {dictation.canRetry ? (
              <RoundButton icon={RotateCcw} label={COMMENT_TEXT.retry} onPress={dictation.retry} />
            ) : null}
            {dictation.isAvailable ? (
              <RoundButton icon={Mic} label={COMMENT_TEXT.dictate} onPress={dictate} />
            ) : null}
            <RoundButton icon={Check} label={COMMENT_TEXT.done} onPress={onDone} isMain />
          </>
        )}
      </View>
    </View>
  );
}

function Recording({ dictation }: { dictation: CommentDictation }) {
  if (dictation.isProcessing) {
    return (
      <>
        <LoadingSpinner size="small" color={styles.hint.color} />
        <Text style={styles.status}>{COMMENT_TEXT.writing}</Text>
      </>
    );
  }
  return (
    <>
      <RoundButton icon={X} label={COMMENT_TEXT.cancel} onPress={dictation.cancel} />
      <Text style={styles.status}>{clock(dictation.duration)}</Text>
      <RoundButton icon={Square} label={COMMENT_TEXT.stop} onPress={dictation.stop} isMain />
    </>
  );
}

/** One field for all comments, so that the keyboard of a phone stays up between them. */
function CommentField({
  edit,
  comment,
  isBusy,
  onWrite,
  onDone,
}: Pick<CommentPanelProps, "edit" | "onWrite" | "onDone"> & {
  comment: string;
  isBusy: boolean;
}) {
  const ref = useRef<EditingTextInputHandle>(null);
  const text = textOf(edit, comment);
  const first = useRef(text).current;
  useEffect(() => {
    if (ref.current && ref.current.getText() !== text) ref.current.replaceText(text);
  }, [text]);
  // In a browser the buttons of a recording take the focus; on a phone it never leaves the field.
  const refocus = isWeb && isBusy;
  useEffect(() => {
    if (!refocus) ref.current?.focus();
  }, [comment, refocus]);
  useFittingBox(ref, text, false);
  const onKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      if (isNative || event.nativeEvent.key !== "Enter") return;
      const { shiftKey, isComposing } = event.nativeEvent as unknown as KeyboardEvent;
      if (shiftKey || isComposing) return;
      event.preventDefault();
      onDone();
    },
    [onDone],
  );
  const mark = edit.marks.findIndex(({ id }) => id === comment);
  const label = COMMENT_TEXT.placeholder(mark === -1 ? null : mark + 1);
  return (
    <EditingTextInput
      ref={ref}
      initialValue={first}
      onChangeText={onWrite}
      onKeyPress={onKeyPress}
      multiline
      numberOfLines={isNative ? undefined : 1}
      placeholder={label}
      selectionColor={styles.selection.color}
      accessibilityLabel={label}
      style={styles.field}
      testID="image-comment-field"
    />
  );
}

function Choice({
  id,
  label,
  isOpen,
  onOpen,
}: {
  id: string;
  label: string;
  isOpen: boolean;
  onOpen: (comment: string) => void;
}) {
  const press = useCallback(() => onOpen(id), [id, onOpen]);
  return (
    <PressHighlight
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={isOpen}
      highlightStyle={styles.choiceOpen}
      onPress={press}
      style={isOpen ? styles.choiceOpen : styles.choice}
      testID={`image-comment-choice-${id}`}
    >
      <Text style={isOpen ? styles.choiceTextOpen : styles.choiceText}>{label}</Text>
    </PressHighlight>
  );
}

function RoundButton({
  icon: Icon,
  label,
  onPress,
  isMain = false,
}: {
  icon: ComponentType<{ size?: number; color?: string }>;
  label: string;
  onPress: () => void;
  isMain?: boolean;
}) {
  return (
    <ToolbarButton
      label={label}
      compact
      round
      hitSlop={4}
      onPress={onPress}
      style={isMain ? styles.mainButton : undefined}
      testID={`image-comment-${label.split(" ")[0]?.toLowerCase()}`}
    >
      <Icon size={20} color={isMain ? styles.mainIcon.color : styles.icon.color} />
    </ToolbarButton>
  );
}

const styles = StyleSheet.create((theme) => {
  const choice = {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: theme.spacing[3],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  } as const;
  const choiceText = { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm } as const;
  const card = {
    alignSelf: "center",
    width: "100%",
    maxWidth: 640,
    gap: theme.spacing[2],
    padding: theme.spacing[3],
  } as const;
  return {
    panel: {
      ...card,
      borderRadius: theme.borderRadius.lg,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface1,
    },
    // On the viewer's dark ground, in every theme.
    caption: { ...card, gap: theme.spacing[1], alignItems: "center" },
    hint: { color: "rgba(255, 255, 255, 0.7)", fontSize: theme.fontSize.sm },
    sent: { color: "#fff", fontSize: theme.fontSize.base, textAlign: "center" },
    choices: { gap: theme.spacing[2] },
    selection: { color: theme.colors.accentBright },
    choice,
    choiceOpen: {
      ...choice,
      borderColor: theme.colors.accentBright,
      backgroundColor: theme.colors.surface3,
    },
    choiceText,
    choiceTextOpen: { ...choiceText, color: theme.colors.foreground },
    field: {
      color: theme.colors.foreground,
      fontFamily: theme.fontFamily.ui,
      fontSize: theme.fontSize.content,
      lineHeight: Math.round(theme.fontSize.content * 1.4),
      minHeight: 40,
      maxHeight: 120,
      paddingVertical: theme.spacing[2],
      paddingHorizontal: theme.spacing[3],
      borderRadius: theme.borderRadius.md,
      backgroundColor: theme.colors.surface0,
      textAlignVertical: "top",
    },
    problem: { color: theme.colors.destructive, fontSize: theme.fontSize.sm },
    actions: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], minHeight: 36 },
    space: { flex: 1 },
    status: { flex: 1, color: theme.colors.foregroundMuted, fontSize: theme.fontSize.base },
    mainButton: { backgroundColor: theme.colors.accent },
    icon: { color: theme.colors.foreground },
    mainIcon: { color: theme.colors.accentForeground },
  };
});
