import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type {
  ModelUpgradePreview,
  ModelUpgradeResult,
  ModelUpgradeSelection,
} from "@getpaseo/protocol/messages";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { SettingsCard, SettingsSelect } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { CheckboxRow } from "@/components/ui/checkbox";
import { familyKey, modes, openForm, type Kind } from "./model";

interface Props {
  data: ModelUpgradePreview;
  only?: string;
  close: () => void;
  apply: (input: ModelUpgradeSelection) => Promise<ModelUpgradeResult>;
}
const kinds = ["profiles", "schedules"] as const;

export function UpgradeSheet({ data, only, close, apply }: Props) {
  const { t } = useTranslation();
  const [form] = useState(() => openForm(data, only));
  const state = useSyncExternalStore(form.subscribe, form.getState);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ModelUpgradeResult>();
  const [error, setError] = useState<string>();
  const options = modes.map((value) => ({ value, label: t(`modelUpgrade.${value}`) }));
  const submit = useCallback(async () => {
    if (state.review) {
      form.review(true);
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      setResult(await apply(state.selection));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }, [apply, form, state]);
  const showEmpty = data.families.length === 0;
  let action = t(state.total === 1 ? "modelUpgrade.itemOne" : "modelUpgrade.items", {
    count: state.total,
  });
  if (state.agents === state.total)
    action = t(state.agents === 1 ? "modelUpgrade.applyOne" : "modelUpgrade.apply", {
      count: state.agents,
    });
  if (state.review) action = t("modelUpgrade.review");
  const footer = useMemo(
    () =>
      result || showEmpty ? (
        <Button onPress={close}>{t("common.actions.close")}</Button>
      ) : (
        <View style={styles.stack}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button
            testID="model-upgrade-submit"
            variant="default"
            disabled={!state.review && !state.total}
            loading={pending}
            onPress={submit}
          >
            {action}
          </Button>
        </View>
      ),
    [result, showEmpty, close, t, error, state, pending, submit, action],
  );
  const answer = (kind: Kind, id: string, value: boolean) => () => form.answer(kind, id, value);
  const toggle = (key: string) => () => form.toggle(key);
  const choose = (kind: Kind) => (value: (typeof modes)[number]) => form.choose(kind, value);
  function review(kind: Kind) {
    if (state.choices[kind] !== "confirm" || !state[kind].length) return null;
    return (
      <View style={styles.stack} key={kind}>
        <Text style={styles.title}>{t(`modelUpgrade.${kind}`)}</Text>
        {state[kind].map((item) => {
          const choice = state.answers[kind].get(item.id);
          const thinking = item.thinkingChange;
          let timing = "";
          if ("paused" in item) timing = item.paused ? t("modelUpgrade.paused") : "";
          if ("nextRunAt" in item && !item.paused && item.nextRunAt)
            timing = t("modelUpgrade.next", { date: new Date(item.nextRunAt).toLocaleString() });
          const detail = [
            item.provider,
            timing,
            thinking &&
              t("modelUpgrade.thinking") + " " + thinking.from + " → " + (thinking.to ?? "∅"),
            item.fastDisabled && t("modelUpgrade.fast"),
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <View key={item.id} style={styles.stack}>
              <View style={styles.copy}>
                <Text style={styles.text}>{item.name}</Text>
                <Text style={styles.muted}>
                  {item.current.label} → {item.latest.label}
                </Text>
                <Text style={styles.muted}>{detail}</Text>
              </View>
              <View style={styles.buttons}>
                {[true, false].map((value) => (
                  <Button
                    size="sm"
                    key={String(value)}
                    variant={choice === value ? "default" : "outline"}
                    disabled={pending}
                    onPress={answer(kind, item.id, value)}
                  >
                    {value ? t("modelUpgrade.update") : t("modelUpgrade.keep")}
                  </Button>
                ))}
              </View>
            </View>
          );
        })}
      </View>
    );
  }
  function body() {
    if (result)
      return (
        <>
          <Text style={styles.title}>
            {t(result.changed === 1 ? "modelUpgrade.updatedOne" : "modelUpgrade.updated", {
              count: result.changed,
            })}
          </Text>
          {kinds.map((k) =>
            result[k].length ? (
              <Text key={k} style={styles.text}>
                {t(`modelUpgrade.${k}`)} · {result[k].map((p) => p.name).join(", ")}
              </Text>
            ) : null,
          )}
          {result.skipped.map((item) => (
            <Text key={item.kind + item.id} style={styles.error}>
              {t("modelUpgrade.skipped")} · {item.id} · {item.reason}
            </Text>
          ))}
        </>
      );
    if (showEmpty)
      return data.unavailable.length ? null : (
        <Text style={styles.text}>{t("modelUpgrade.empty")}</Text>
      );
    if (state.reviewing) return kinds.map(review);
    return (
      <>
        <View style={styles.stack}>
          {data.families.map((f) => {
            const key = familyKey(f);
            const title = f.label + " → " + f.latest.label;
            const details = [
              f.providerLabel,
              ...f.models.map(
                (m) =>
                  t(m.count === 1 ? "modelUpgrade.agentOne" : "modelUpgrade.agents", {
                    count: m.count,
                  }) +
                  " · " +
                  m.label,
              ),
              t("modelUpgrade.open", { count: f.live }),
            ];
            return (
              <CheckboxRow
                key={key}
                style={styles.row}
                checked={state.checked.has(key)}
                onToggle={toggle(key)}
                disabled={pending}
                accessibilityLabel={f.providerLabel + " " + title}
              >
                <View style={styles.family}>
                  <Text style={styles.title}>{title}</Text>
                  <Text style={styles.muted}>{details.join(" · ")}</Text>
                </View>
              </CheckboxRow>
            );
          })}
        </View>
        {state.profiles.length || state.schedules.length ? (
          <SettingsCard>
            {kinds.map((kind) =>
              state[kind].length ? (
                <SettingsSelect
                  key={kind}
                  label={t(`modelUpgrade.${kind}`) + " (" + state[kind].length + ")"}
                  options={options}
                  disabled={pending}
                  value={state.choices[kind]}
                  onValueChange={choose(kind)}
                />
              ) : null,
            )}
          </SettingsCard>
        ) : null}
        {state.agents > 0 ? <Text style={styles.muted}>{t("modelUpgrade.help")}</Text> : null}
      </>
    );
  }
  const header = useMemo(
    () => ({
      title: t("modelUpgrade.title"),
      back:
        state.reviewing && !result && !pending ? { onPress: () => form.review(false) } : undefined,
    }),
    [t, state.reviewing, result, pending, form],
  );
  return (
    <AdaptiveModalSheet
      visible
      onClose={close}
      testID="model-upgrade-sheet"
      desktopMaxWidth={510}
      header={header}
      footer={footer}
      contentStyle={styles.content}
    >
      {body()}
      {!result && data.unavailable.length ? (
        <Text style={styles.error}>
          {t("modelUpgrade.unavailable")} · {data.unavailable.join(", ")}
        </Text>
      ) : null}
    </AdaptiveModalSheet>
  );
}
const styles = StyleSheet.create((theme) => ({
  content: { gap: theme.spacing[4] },
  stack: { gap: theme.spacing[3] },
  copy: { gap: theme.spacing[1] },
  family: { flex: 1, gap: theme.spacing[1] },
  buttons: { flexDirection: "row", gap: theme.spacing[2] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[2],
  },
  title: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
  },
  text: { fontSize: theme.fontSize.base, color: theme.colors.foreground },
  muted: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  error: { fontSize: theme.fontSize.sm, color: theme.colors.destructive },
}));
