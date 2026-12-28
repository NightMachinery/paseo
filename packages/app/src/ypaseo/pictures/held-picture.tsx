// YPaseo fork: see YPASEO.md. What stands in the place of a picture from the internet until it is
// tapped, if it has a line of its own.
import { useCallback, useContext, useMemo, type MouseEvent } from "react";
import { Image as ImageIcon } from "lucide-react-native";
import {
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useOpenLinkMenu } from "@/components/markdown/link-menu";
import { PressHighlight } from "@/components/ui/press-highlight";
import { isWeb } from "@/constants/platform";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { hintData } from "@/ypaseo/evil/hint-data";
import { heldPictureLabel, heldPictureUrl, PICTURE_TEXT, type HeldPicture } from "./remote-picture";
import { loadPicture } from "./settings";
import { ShownPicturesContext } from "./use-remote-pictures";

const mutedIcon = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedImageIcon = withUnistyles(ImageIcon);

/** What a copied selection holds: the picture as the agent wrote it. */
export function heldPictureCopyData({ address, alt }: HeldPicture) {
  return {
    paseoMarkdownTag: "img",
    paseoMarkdownSrc: address,
    paseoMarkdownAlt: alt,
  } as const;
}

export function HeldPictureBox({ code }: { code: string }) {
  const held = useContext(ShownPicturesContext).held.get(code.trim());
  // Only a fence the agent wrote itself has no picture.
  return held ? <Box held={held} /> : <Text style={styles.address}>{code}</Text>;
}

function Box({ held }: { held: HeldPicture }) {
  const { address, alt, failed, id } = held;
  const label = heldPictureLabel(held);
  const openMenu = useOpenLinkMenu();
  const press = useCallback(() => loadPicture(address), [address]);
  const hold = useCallback(
    ({ nativeEvent }: GestureResponderEvent) => {
      openMenu?.({ url: heldPictureUrl(id) }, { x: nativeEvent.pageX, y: nativeEvent.pageY });
    },
    [openMenu, id],
  );
  const mouse = useMemo(
    () =>
      isWeb
        ? {
            onContextMenu: (event: MouseEvent) => {
              event.preventDefault();
              event.stopPropagation();
              openMenu?.({ url: heldPictureUrl(id) }, { x: event.pageX, y: event.pageY });
            },
          }
        : null,
    [openMenu, id],
  );
  const dataSet = useMemo(() => hintData("media", heldPictureCopyData(held)), [held]);
  return (
    <PressHighlight
      {...mouse}
      onPress={press}
      onLongPress={isWeb ? undefined : hold}
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${failed ? PICTURE_TEXT.retry : PICTURE_TEXT.tap}`}
      accessibilityHint={address}
      dataSet={dataSet}
      style={boxStyle}
      highlightStyle={styles.boxActive}
      testID="held-picture"
    >
      <ThemedImageIcon size={ICON_SIZE.md} uniProps={mutedIcon} />
      <View style={styles.words}>
        <Text style={styles.label} testID="held-picture-label">
          {label}
        </Text>
        <Text style={styles.address} testID="held-picture-address">
          {address}
        </Text>
        {alt ? <Text style={styles.alt}>“{alt}”</Text> : null}
      </View>
      <Text style={styles.action}>{failed ? PICTURE_TEXT.retry : PICTURE_TEXT.tap}</Text>
    </PressHighlight>
  );
}

type BoxState = PressableStateCallbackType & { hovered?: boolean };
const boxStyle = ({ hovered }: BoxState) => [styles.box, hovered && styles.boxActive];

const styles = StyleSheet.create((theme) => ({
  box: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[3],
    padding: theme.spacing[3],
    borderWidth: theme.borderWidth[1],
    borderStyle: "dashed",
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
  },
  boxActive: { backgroundColor: theme.colors.surface2 },
  words: { flex: 1, minWidth: 0, gap: theme.spacing[1] },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  address: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    ...(isWeb ? { overflowWrap: "anywhere" } : null),
  },
  alt: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  action: { color: theme.colors.accentBright, fontSize: theme.fontSize.sm },
}));
