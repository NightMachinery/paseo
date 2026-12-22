import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import type { ConfirmDialogInput } from "@/utils/confirm-dialog";

import { RewindKeep, type KeepChoice } from "./rewind-keep";

type RewindDialogInput = ConfirmDialogInput & { keep?: KeepChoice };
export function useRewindDialog() {
  const [dialog, setDialog] = useState<RewindDialogInput | null>(null);
  const pending = useRef<((result: boolean) => void) | null>(null);
  useEffect(
    () => () => {
      pending.current?.(false);
    },
    [],
  );
  const confirm = useCallback(
    (input: RewindDialogInput) =>
      new Promise<boolean>((resolve) => {
        pending.current?.(false);
        pending.current = resolve;
        setDialog(input);
      }),
    [],
  );
  const answer = useCallback((result: boolean) => {
    pending.current?.(result);
    pending.current = null;
    setDialog(null);
  }, []);
  const cancel = useCallback(() => answer(false), [answer]);
  const accept = useCallback(() => answer(true), [answer]);
  const { t } = useTranslation();
  const header = useMemo(() => ({ title: dialog?.title ?? "" }), [dialog]);
  const changeKeep = useCallback(
    (checked: boolean) => {
      if (!dialog?.keep) return;
      const keep = dialog.keep;
      keep.onChange(checked);
      setDialog({ ...dialog, keep: { ...keep, checked } });
    },
    [dialog],
  );
  const sheet = dialog ? (
    <AdaptiveModalSheet header={header} visible onClose={cancel} testID="rewind-dialog">
      <Text style={styles.message}>{dialog.message}</Text>
      {dialog.keep ? <RewindKeep {...dialog.keep} onChange={changeKeep} /> : null}
      <View style={styles.actions}>
        <Button variant="secondary" onPress={cancel}>
          {t("common.actions.cancel")}
        </Button>
        <Button
          variant={dialog.destructive ? "destructive" : "default"}
          testID="confirm-rewind"
          onPress={accept}
        >
          {dialog.confirmLabel}
        </Button>
      </View>
    </AdaptiveModalSheet>
  ) : null;
  return { confirm, sheet };
}
const styles = StyleSheet.create((theme) => ({
  message: {
    fontSize: theme.fontSize.base,
    color: theme.colors.foreground,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
    paddingTop: theme.spacing[4],
  },
}));
