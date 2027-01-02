// YPaseo fork: see YPASEO.md (message delivery, chat display). The rows of a sheet of one agent's
// own settings, each saved on the host when pressed.
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import Check from "lucide-react-native/icons/check";
import { PressHighlight } from "@/components/ui/press-highlight";

const Selected = withUnistyles(Check, (theme) => ({
  size: theme.iconSize.md,
  color: theme.colors.foreground,
}));

export function useAgentSheetSave(failure: string) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = useCallback(
    async (change: () => Promise<unknown>) => {
      setSaving(true);
      setError("");
      try {
        await change();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : failure);
      } finally {
        setSaving(false);
      }
    },
    [failure],
  );
  return { saving, error, save };
}

export function AgentSheetChoice({
  testID,
  label,
  help,
  checked,
  change,
  saving,
  save,
}: {
  testID: string;
  label: string;
  help: string;
  checked: boolean;
  change: () => Promise<unknown>;
  saving: boolean;
  save: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const select = useCallback(() => void save(change), [change, save]);
  const state = useMemo(() => ({ checked, disabled: saving }), [checked, saving]);
  const style = checked ? [agentSheetStyles.row, agentSheetStyles.highlight] : agentSheetStyles.row;
  return (
    <PressHighlight
      testID={testID}
      accessibilityRole="radio"
      aria-checked={checked}
      accessibilityState={state}
      accessibilityLabel={label}
      accessibilityHint={help}
      disabled={saving}
      onPress={select}
      style={style}
    >
      <View style={agentSheetStyles.copy}>
        <Text style={agentSheetStyles.label}>{label}</Text>
        <Text style={agentSheetStyles.help}>{help}</Text>
      </View>
      {checked ? <Selected /> : null}
    </PressHighlight>
  );
}

export const agentSheetStyles = StyleSheet.create((theme) => ({
  body: { paddingHorizontal: theme.spacing[3], paddingBottom: theme.spacing[4] },
  heading: {
    fontSize: theme.fontSize.base,
    fontWeight: "600",
    color: theme.colors.foreground,
    marginHorizontal: theme.spacing[3],
    marginTop: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  note: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    marginHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    gap: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
  },
  highlight: { backgroundColor: theme.colors.surface2 },
  copy: { flex: 1, gap: theme.spacing[1] },
  label: { fontSize: theme.fontSize.base, color: theme.colors.foreground },
  help: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
}));
