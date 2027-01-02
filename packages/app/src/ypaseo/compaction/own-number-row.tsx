// YPaseo fork: see YPASEO.md (compaction limits). The row of a sheet where a number of one's own is
// written, with what is wrong with it below.
import { useCallback, useMemo, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Check from "lucide-react-native/icons/check";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";
import { isNative } from "@/constants/platform";
import { agentSheetStyles } from "../agent-sheet-choice";

const Selected = withUnistyles(Check, (theme) => ({
  size: theme.iconSize.md,
  color: theme.colors.foreground,
}));

/** The number that was written, or why it cannot be used. */
export type ReadNumber = { value: number } | { problem: string };

/** Keyed by its value from outside: a saved number builds the row anew. */
export function OwnNumberRow({
  label = "Own number",
  accessibilityLabel,
  placeholder,
  current,
  read,
  set,
  testID,
  saving,
  save,
}: {
  label?: string;
  accessibilityLabel: string;
  placeholder: string;
  /** The number in force here as text; absent when another row is chosen. */
  current: string | undefined;
  read: (text: string) => ReadNumber;
  set: (value: number) => Promise<unknown>;
  testID: string;
  saving: boolean;
  save: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const [text, setText] = useState(current ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const submit = useCallback(() => {
    const result = read(text);
    setProblem("problem" in result ? result.problem : null);
    if ("problem" in result) return;
    // Saving rebuilds this row. If its field still had the focus, Android would hand it to the
    // message box behind the sheet: the keyboard would stay, and typing would go there.
    if (isNative) Keyboard.dismiss();
    void save(() => set(result.value));
  }, [read, save, set, text]);
  const edit = useCallback((next: string) => {
    setText(next);
    setProblem(null);
  }, []);
  const style = useMemo(
    () => [agentSheetStyles.row, current !== undefined && agentSheetStyles.highlight],
    [current],
  );
  return (
    <View>
      <View style={style} testID={`${testID}-number`}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.input}>
          <FormTextInput
            size="sm"
            initialValue={current ?? ""}
            onChangeText={edit}
            onSubmitEditing={submit}
            placeholder={placeholder}
            accessibilityLabel={accessibilityLabel}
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

const styles = StyleSheet.create((theme) => ({
  label: { flex: 1, fontSize: theme.fontSize.base, color: theme.colors.foreground },
  // The field has the colour of a chosen row, so only the line shows that it can be edited there.
  input: {
    width: 112,
    borderWidth: 1,
    borderColor: theme.colors.borderAccent,
    borderRadius: theme.borderRadius.md,
  },
  problem: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.palette.red[300],
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
}));
