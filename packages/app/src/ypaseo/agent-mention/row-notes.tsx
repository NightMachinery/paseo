// YPaseo fork: see YPASEO.md ("@@"). The lines below an agent in the "@@" list: its workspace, and
// the desk nodes it holds. On the row's own line a phone has no room for them.
import type { ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ClipboardList from "lucide-react-native/icons/clipboard-list";
import Folder from "lucide-react-native/icons/folder";
import { mutedIconColorMapping } from "@/components/ui/icon-color";

export interface AutocompleteNote {
  kind: "workspace" | "desk";
  text: string;
}

const ICONS = {
  workspace: withUnistyles(Folder, mutedIconColorMapping),
  desk: withUnistyles(ClipboardList, mutedIconColorMapping),
};
const ICON_SIZE = 11;

export function RowNotes({ notes }: { notes: readonly AutocompleteNote[] }): ReactElement {
  return (
    <>
      {notes.map(({ kind, text }) => {
        const Icon = ICONS[kind];
        return (
          <View key={kind} style={styles.note} testID={`autocomplete-note-${kind}`}>
            <View style={styles.icon}>
              <Icon size={ICON_SIZE} />
            </View>
            <Text style={styles.text} numberOfLines={2}>
              {text}
            </Text>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[1],
  },
  icon: {
    height: theme.fontSize.sm * 1.4,
    justifyContent: "center",
  },
  text: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: theme.fontSize.sm * 1.4,
  },
}));
