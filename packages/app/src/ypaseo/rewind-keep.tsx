import { useCallback } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { CheckboxRow } from "@/components/ui/checkbox";

export interface KeepChoice {
  count: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

// Popover arrow keys and activation use the same registration as MenuItem.
const menuItem = { menuItem: "true", menuDisabled: "false" };
export function RewindKeep({
  count,
  checked,
  onChange,
  inMenu,
}: KeepChoice & { inMenu?: boolean }) {
  const { t } = useTranslation();
  const toggle = useCallback(() => onChange(!checked), [onChange, checked]);
  if (!count) return null;
  const label = t("rewind.keep", { messages: t("rewind.message", { count }) });
  const hint = t("rewind.keepHint");
  return (
    <CheckboxRow
      dataSet={inMenu ? menuItem : undefined}
      checked={checked}
      onToggle={toggle}
      accessibilityLabel={label + " " + hint}
      style={styles.row}
      testID="rewind-keep"
    >
      <View style={styles.copy}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </CheckboxRow>
  );
}
const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    borderRadius: theme.borderRadius.sm,
  },
  copy: { flexShrink: 1, gap: theme.spacing[1] },
  label: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  hint: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
