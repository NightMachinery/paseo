// YPaseo fork: see YPASEO.md (compaction limits). The numbers a saved profile gives its agents.
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  COMPACTION_PROGRAM_NAMES,
  type CompactionField,
  formatTokens,
  minimumCompaction,
} from "@getpaseo/protocol/ypaseo/compaction";
import type {
  AgentProfileFormModel,
  AgentProfileFormState,
} from "@/agent-profiles/internal/profile-form-model";
import type { ControlSize } from "@/components/ui/control-geometry";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { useSessionStore } from "@/stores/session-store";
import { profileNumber } from "./profile-numbers";
import { compactionProgram, FIELD_TITLES } from "./view";

export function ProfileCompactionFields({
  serverId,
  model,
  state,
  controlSize,
}: {
  serverId: string;
  model: AgentProfileFormModel;
  state: AgentProfileFormState;
  controlSize: ControlSize;
}) {
  const programs = useSessionStore(
    (s) => s.sessions[serverId]?.serverInfo?.features?.compactionLimits?.programs,
  );
  const program = compactionProgram(programs, state.provider);
  if (!program) return null;
  const name = COMPACTION_PROGRAM_NAMES[program];

  function hint(field: CompactionField, text: string) {
    const { value } = profileNumber(field, text);
    const minimum = minimumCompaction(field, program);
    if (typeof value === "number" && value < minimum)
      return `${name} cannot compact below ${formatTokens(minimum)}, so that is what counts.`;
    return field === "compactAt"
      ? `Tokens, such as 250k. Empty follows the workspace; off leaves it to ${name}'s settings.`
      : "Tokens, such as 150k. Empty follows the workspace; off is never.";
  }
  function numberField(
    field: CompactionField,
    text: string,
    onChangeText: (value: string) => void,
  ) {
    const { problem } = profileNumber(field, text);
    return (
      <Field
        label={FIELD_TITLES[field]}
        hint={hint(field, text)}
        error={problem}
        testID={`agent-profile-${field}-field`}
      >
        <FormTextInput
          initialValue={text}
          onChangeText={onChangeText}
          placeholder="Follow the workspace"
          autoCapitalize="none"
          autoCorrect={false}
          invalid={Boolean(problem)}
          editable={!state.isSubmitting}
          size={controlSize}
          accessibilityLabel={FIELD_TITLES[field]}
          testID={`agent-profile-${field}-input`}
        />
      </Field>
    );
  }
  return (
    <View style={styles.fields}>
      {numberField("compactAt", state.compactAt, model.setCompactAt)}
      {numberField("afterReply", state.compactAfterReply, model.setCompactAfterReply)}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({ fields: { gap: theme.spacing[4] } }));
