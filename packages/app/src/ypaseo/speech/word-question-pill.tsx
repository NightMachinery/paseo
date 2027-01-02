// YPaseo fork: see YPASEO.md. A mark (word-question.ts) among the composer's attachments.
import { useCallback } from "react";
import CircleHelp from "lucide-react-native/icons/circle-question-mark";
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
  const about = question.grammar ? `the grammar of ${question.text}` : question.text;
  return (
    <AttachmentPill
      testID="word-question-pill"
      onOpen={nothing}
      onRemove={remove}
      openAccessibilityLabel={`Ask about ${about}`}
      removeAccessibilityLabel={`Do not ask about ${about}`}
      disabled={disabled}
    >
      <AttachmentLabel
        icon={icon}
        title={question.text}
        subtitle={question.grammar ? "Explain the grammar" : "Ask about this"}
      />
    </AttachmentPill>
  );
}
