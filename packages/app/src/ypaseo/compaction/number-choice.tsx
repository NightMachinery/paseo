// YPaseo fork: see YPASEO.md (compaction limits). One of the two numbers in a sheet: follow the
// wider level, a number of one's own, or none.
import { useCallback } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  type CompactionChoice,
  type CompactionField,
  type CompactionNumber,
  type CompactionProgram,
  compactionProblem,
  parseTokens,
} from "@getpaseo/protocol/ypaseo/compaction";
import { AgentSheetChoice, agentSheetStyles } from "../agent-sheet-choice";
import { OwnNumberRow, type ReadNumber } from "./own-number-row";
import { FIELD_NOTES, FIELD_TITLES, tokensText } from "./view";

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
  change,
  ...row
}: Omit<CompactionNumberChoiceProps, "followRow" | "noneRow" | "status">) {
  const read = useCallback(
    (text: string): ReadNumber => {
      const tokens = parseTokens(text);
      if (tokens === null) return { problem: "Write a number of tokens, such as 250k." };
      const problem = compactionProblem(field, tokens, program);
      return problem ? { problem } : { value: tokens };
    },
    [field, program],
  );
  const set = useCallback((tokens: number) => change(field, tokens), [change, field]);
  return (
    <OwnNumberRow
      {...row}
      accessibilityLabel={`${FIELD_TITLES[field]}, own number of tokens`}
      placeholder="250k"
      current={typeof value === "number" ? tokensText(value) : undefined}
      read={read}
      set={set}
    />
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
  status: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
}));
