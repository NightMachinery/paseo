// YPaseo fork: see YPASEO.md (comments on images). A small image with what was written about it.
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import type { AttachmentMetadata } from "@/attachments/types";
import { AttachmentThumbnail, AttachmentThumbnailPlaceholder } from "@/components/attachment-pill";
import { countOf } from "./edit";
import { COMMENT_TEXT } from "./text";

export function CommentedThumbnail({
  metadata,
  comments = metadata?.comments,
}: {
  /** Null while it loads. */
  metadata: AttachmentMetadata | null;
  comments?: ImageComments;
}) {
  const thumbnail = metadata ? (
    <AttachmentThumbnail metadata={metadata} />
  ) : (
    <AttachmentThumbnailPlaceholder />
  );
  const count = countOf(comments);
  if (count === 0) return thumbnail;
  const first = comments?.whole ?? comments?.marks?.[0]?.text;
  return (
    <View style={styles.row} testID="image-with-comments">
      {thumbnail}
      <View style={styles.words}>
        <Text style={styles.comment} numberOfLines={count === 1 ? 2 : 1}>
          {first}
        </Text>
        {count > 1 ? <Text style={styles.count}>{COMMENT_TEXT.count(count)}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 260,
    backgroundColor: theme.colors.surface1,
  },
  words: { flexShrink: 1, minWidth: 0, paddingHorizontal: theme.spacing[2] },
  comment: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  count: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
}));
