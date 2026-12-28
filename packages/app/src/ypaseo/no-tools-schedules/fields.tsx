import { useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/status-badge";
import type { ScheduleFormModel, ScheduleFormState } from "@/schedules/schedule-form-model";
import { confirmDialog } from "@/utils/confirm-dialog";
import type { TextField } from "./model";

export function NoToolsBadge() {
  const { t } = useTranslation();
  return (
    <View style={styles.badge}>
      <StatusBadge size="xs" label={t("noToolsSchedules.label")} />
    </View>
  );
}

interface Props {
  model: ScheduleFormModel;
  state: ScheduleFormState;
}

export function NoToolsFields({ model, state }: Props) {
  const { t } = useTranslation();
  const { visible, draft, errors, providerLabel } = state.noTools;
  const label = t("noToolsSchedules.label");
  const handleToggle = useCallback(
    (enabled: boolean) => {
      void model.setNoTools(enabled, () =>
        confirmDialog({
          title: t("noToolsSchedules.confirmTitle"),
          message: t("noToolsSchedules.confirmMessage"),
          confirmLabel: t("noToolsSchedules.turnOn"),
          destructive: true,
        }),
      );
    },
    [model, t],
  );
  const toggle = useMemo(
    () => (
      <Switch
        testID="schedule-no-tools"
        accessibilityLabel={label}
        value={draft.enabled}
        onValueChange={handleToggle}
      />
    ),
    [label, draft.enabled, handleToggle],
  );
  if (!visible)
    return errors.enabled === "updateHost" ? (
      <Text style={styles.error}>{t("noToolsSchedules.updateHost")}</Text>
    ) : null;
  const input = (key: TextField, name: string) => ({
    initialValue: draft[key],
    onChangeText: (value: string) => model.setNoToolsText(key, value),
    testID: "schedule-" + key,
    accessibilityLabel: name,
    invalid: Boolean(errors[key]),
    autoCapitalize: "none" as const,
    autoCorrect: false,
  });
  function command(phase: "before" | "after") {
    const timeout = `${phase}Timeout` as const;
    const name = t(`noToolsSchedules.${phase}`);
    const error = errors[phase] ?? errors[timeout];
    return (
      <View style={styles.group}>
        <View style={styles.row}>
          <View style={styles.command}>
            <Field label={name}>
              <FormTextInput monospace {...input(phase, name)} />
            </Field>
          </View>
          <View style={styles.limit}>
            <Field label={t("noToolsSchedules.limit")}>
              <FormTextInput
                {...input(timeout, t("noToolsSchedules.limitLabel", { name }))}
                keyboardType="number-pad"
                placeholder="120"
              />
            </Field>
          </View>
        </View>
        {error ? (
          <Text style={styles.error}>{t(`noToolsSchedules.${error}`)}</Text>
        ) : (
          <Text style={styles.hint}>{t(`noToolsSchedules.${phase}Hint`)}</Text>
        )}
      </View>
    );
  }
  const format = t("noToolsSchedules.format");
  return (
    <>
      <Field label={label} hint={t("noToolsSchedules.hint")} trailing={toggle}>
        {errors.enabled && state.selectedProvider && !state.providerSnapshotRequest ? (
          <Text style={styles.error}>
            {t("noToolsSchedules.unsupported", {
              provider: providerLabel ?? state.selectedProvider,
            })}
          </Text>
        ) : null}
      </Field>
      {draft.enabled && (
        <>
          {command("before")}
          <Field
            label={format}
            hint={t("noToolsSchedules.formatHint")}
            error={errors.answerSchema && t("noToolsSchedules.invalidSchema")}
          >
            <FormTextInput
              monospace
              {...input("answerSchema", format)}
              style={styles.schema}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
          </Field>
          {command("after")}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  badge: { alignSelf: "flex-start", marginTop: theme.spacing[1] },
  group: { gap: theme.spacing[2] },
  row: { flexDirection: "row", gap: theme.spacing[3], alignItems: "flex-end" },
  command: { flex: 1, minWidth: 0 },
  limit: { width: 88 },
  schema: { minHeight: 96 },

  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: Math.round(theme.fontSize.sm * 1.4),
  },
  error: { color: theme.colors.palette.red[300], fontSize: theme.fontSize.sm },
}));
