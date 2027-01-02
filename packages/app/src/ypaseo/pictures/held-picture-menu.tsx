// YPaseo fork: see YPASEO.md. The link menu of a picture that waits for a tap: its whole address, for
// a placeholder too small to show it.
import { useCallback, useMemo } from "react";
import * as Clipboard from "expo-clipboard";
import Copy from "lucide-react-native/icons/copy";
import ImageIcon from "lucide-react-native/icons/image";
import { Text } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { ContextMenuContent, ContextMenuItem } from "@/components/ui/context-menu";
import { isWeb } from "@/constants/platform";
import { useToast } from "@/contexts/toast-context";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { heldPictureLabel, PICTURE_TEXT, type HeldPicture } from "./remote-picture";
import { loadPicture } from "./settings";

const mutedIcon = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedImageIcon = withUnistyles(ImageIcon);
const ThemedCopy = withUnistyles(Copy);
const MENU_WIDTH = 520;

export function HeldPictureMenu({ held, testID }: { held: HeldPicture; testID: string }) {
  const toast = useToast();
  const { address } = held;
  const load = useCallback(() => loadPicture(address), [address]);
  const copy = useCallback(() => {
    void Clipboard.setStringAsync(address).then(
      () => toast.copied(PICTURE_TEXT.copied),
      () => toast.error(PICTURE_TEXT.copyFailed),
    );
  }, [address, toast]);
  const loadIcon = useMemo(() => <ThemedImageIcon size={ICON_SIZE.sm} uniProps={mutedIcon} />, []);
  const copyIcon = useMemo(() => <ThemedCopy size={ICON_SIZE.sm} uniProps={mutedIcon} />, []);
  return (
    <ContextMenuContent testID={testID} sheetTitle={heldPictureLabel(held)} maxWidth={MENU_WIDTH}>
      <Text selectable style={styles.menuAddress} testID={`${testID}-address`}>
        {address}
      </Text>
      <ContextMenuItem leading={loadIcon} onSelect={load} testID={`${testID}-load`}>
        {PICTURE_TEXT.load}
      </ContextMenuItem>
      <ContextMenuItem leading={copyIcon} onSelect={copy} testID={`${testID}-copy`}>
        {PICTURE_TEXT.copy}
      </ContextMenuItem>
    </ContextMenuContent>
  );
}

const styles = StyleSheet.create((theme) => ({
  menuAddress: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    ...(isWeb ? { overflowWrap: "anywhere" } : null),
  },
}));
