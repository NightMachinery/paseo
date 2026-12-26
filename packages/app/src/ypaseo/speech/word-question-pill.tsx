// YPaseo fork: see YPASEO.md. A marked word (word-question.ts) among the composer's attachments.
import { useCallback } from "react";
import { CircleHelp } from "lucide-react-native";
import { withUnistyles } from "react-native-unistyles";
import { AttachmentLabel, AttachmentPill } from "@/components/attachment-pill";
import type { Theme } from "@/styles/theme";
import type { WordQuestion } from "./word-question-schema";

const ThemedHelp = withUnistyles(CircleHelp, (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
}));
const icon = <ThemedHelp size={18} />;
const nothing = () => {};

export function WordQuestionPill({
  question,
  index,
  disabled,
  onRemove,
}: {
  question: WordQuestion;
  index: number;
  disabled: boolean;
  onRemove: (index: number) => void;
}) {
  const remove = useCallback(() => onRemove(index), [index, onRemove]);
  return (
    <AttachmentPill
      testID="word-question-pill"
      onOpen={nothing}
      onRemove={remove}
      openAccessibilityLabel={`Ask about ${question.text}`}
      removeAccessibilityLabel={`Do not ask about ${question.text}`}
      disabled={disabled}
    >
      <AttachmentLabel icon={icon} title={question.text} subtitle="Ask about this" />
    </AttachmentPill>
  );
}
