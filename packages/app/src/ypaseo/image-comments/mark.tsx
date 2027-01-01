// YPaseo fork: see YPASEO.md (comments on images). A numbered mark on an open image.
import { useMemo } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { fraction, type ImageMark } from "@getpaseo/protocol/ypaseo/image-comments";
import { UnscaledAt } from "@/components/zoomable-viewport/unscaled";

const SIZE = 28;

export function Marks({
  marks,
  open,
}: {
  marks: readonly (ImageMark & { id?: string })[];
  open: string | null;
}) {
  return marks.map((mark, index) => (
    // eslint-disable-next-line react/no-array-index-key -- the number is the mark's name
    <Mark key={index} mark={mark} number={index + 1} isOpen={open !== null && mark.id === open} />
  ));
}

function Mark({ mark, number, isOpen }: { mark: ImageMark; number: number; isOpen: boolean }) {
  const place = useMemo(() => ({ x: fraction(mark.x), y: fraction(mark.y) }), [mark.x, mark.y]);
  return (
    <UnscaledAt place={place} size={SIZE}>
      <View style={isOpen ? styles.open : styles.mark} testID={`image-mark-${number}`}>
        <Text style={styles.number}>{number}</Text>
      </View>
    </UnscaledAt>
  );
}

const styles = StyleSheet.create((theme) => {
  const mark = {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "rgba(224, 32, 44, 0.85)",
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return {
    mark,
    open: { ...mark, borderWidth: 3, backgroundColor: "rgb(224, 32, 44)" },
    number: {
      color: "#fff",
      fontSize: theme.fontSize.sm,
      fontWeight: theme.fontWeight.semibold,
      lineHeight: theme.fontSize.sm * 1.2,
    },
  };
});
