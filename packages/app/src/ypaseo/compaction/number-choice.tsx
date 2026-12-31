// YPaseo fork: see YPASEO.md (compaction limits). One of the two numbers in a sheet: follow the
// wider level, a number of one's own, or none.
import { useCallback, useMemo, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Check } from "lucide-react-native";
import {
  type CompactionChoice,
  type CompactionField,
  type CompactionNumber,
  type CompactionProgram,
  compactionProblem,
  parseTokens,
} from "@getpaseo/protocol/ypaseo/compaction";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";
import { isNative } from "@/constants/platform";
import { AgentSheetChoice, agentSheetStyles } from "../agent-sheet-choice";
import { FIELD_NOTES, FIELD_TITLES, tokensText } from "./view";

const Selected = withUnistyles(Check, (theme) => ({
  size: theme.iconSize.md,
  color: theme.colors.foreground,
}));

interface Row {
  label: string;
  help: string;
}

export interface CompactionNumberChoiceProps {
  field: CompactionField;
  /** The program the number is for; absent when it is for all of them. */
  program?: CompactionProgram;
  value: CompactionNumber | undefined;
  followRow: Row;
  /** Absent where "none" and following say the same. */
  noneRow?: Row;
  /** What counts now, above the choices. */
  status?: readonly string[];
  testID: string;
  saving: boolean;
  save: (change: () => Promise<unknown>) => Promise<void>;
  change: (field: CompactionField, choice: CompactionChoice) => Promise<unknown>;
}

function NumberRow({
  field,
  program,
  value,
  testID,
  saving,
  save,
  change,
}: Omit<CompactionNumberChoiceProps, "followRow" | "noneRow" | "status">) {
  const current = typeof value === "number" ? value : undefined;
  const initial = current === undefined ? "" : tokensText(current);
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = useCallback(() => {
    const tokens = parseTokens(text);
    const wrong =
      tokens === null
        ? "Write a number of tokens, such as 250k."
        : compactionProblem(field, tokens, program);
    setProblem(wrong);
    if (tokens === null || wrong) return;
    // Saving rebuilds this row. If its field still had the focus, Android would hand it to the
    // message box behind the sheet: the keyboard would stay, and typing would go there.
    if (isNative) Keyboard.dismiss();
    void save(() => change(field, tokens));
  }, [change, field, program, save, text]);
  const edit = useCallback((next: string) => {
    setText(next);
    setProblem(null);
  }, []);
  const label = FIELD_TITLES[field];
  const style = useMemo(
    () => [agentSheetStyles.row, current !== undefined && agentSheetStyles.highlight],
    [current],
  );
  return (
    <View>
      <View style={style} testID={`${testID}-number`}>
        <Text style={styles.label}>Own number</Text>
        <View style={styles.input}>
          <FormTextInput
            size="sm"
            initialValue={initial}
            onChangeText={edit}
            onSubmitEditing={submit}
            placeholder="250k"
            accessibilityLabel={`${label}, own number of tokens`}
            autoCapitalize="none"
            autoCorrect={false}
            invalid={Boolean(problem)}
            testID={`${testID}-input`}
          />
        </View>
        <Button
          size="sm"
          variant="secondary"
          onPress={submit}
          disabled={saving || !text.trim()}
          testID={`${testID}-set`}
        >
          Set
        </Button>
        {current === undefined ? null : <Selected />}
      </View>
      {problem ? (
        <Text accessibilityRole="alert" style={styles.problem} testID={`${testID}-problem`}>
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

export function CompactionNumberChoice({
  followRow,
  noneRow,
  status = [],
  ...props
}: CompactionNumberChoiceProps) {
  const { field, value, testID, saving, save, change } = props;
  const follow = useCallback(() => change(field, "default"), [change, field]);
  const none = useCallback(() => change(field, "none"), [change, field]);
  return (
    <View testID={testID}>
      <Text style={agentSheetStyles.heading}>{FIELD_TITLES[field]}</Text>
      <Text style={agentSheetStyles.note}>{FIELD_NOTES[field]}</Text>
      {status.map((line) => (
        <Text
          key={line}
          accessibilityLiveRegion="polite"
          style={styles.status}
          testID={`${testID}-status`}
        >
          {line}
        </Text>
      ))}
      <AgentSheetChoice
        testID={`${testID}-default`}
        label={followRow.label}
        help={followRow.help}
        checked={value === undefined || (value === "none" && !noneRow)}
        change={follow}
        saving={saving}
        save={save}
      />
      <NumberRow {...props} key={String(value)} />
      {noneRow ? (
        <AgentSheetChoice
          testID={`${testID}-none`}
          label={noneRow.label}
          help={noneRow.help}
          checked={value === "none"}
          change={none}
          saving={saving}
          save={save}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  label: { flex: 1, fontSize: theme.fontSize.base, color: theme.colors.foreground },
  // The field has the colour of a chosen row, so only the line shows that it can be edited there.
  input: {
    width: 112,
    borderWidth: 1,
    borderColor: theme.colors.borderAccent,
    borderRadius: theme.borderRadius.md,
  },
  status: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  problem: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.palette.red[300],
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
}));
