// YPaseo fork: see YPASEO.md (workspace starters). A starter's row in the New workspace project
// picker, the rows of its items, and the page of the picker that lists those.
import { useMemo, type ReactElement } from "react";
import { View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Folder from "lucide-react-native/icons/folder";
import type { WorkspaceStarter } from "@getpaseo/protocol/ypaseo/workspace-starters";
import { ComboboxItem, type ComboboxOption, type ComboboxProps } from "@/components/ui/combobox";
import { MenuSeparator } from "@/components/ui/menu";
import { isLucideIconName, pluginIconComponent } from "@/plugins/icons";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import {
  lucideName,
  starterForOption,
  starterItemForOption,
  starterItemRows,
  type StarterChoice,
} from "./starters";
import type { StarterPickerState } from "./use-starters";

interface OptionRow {
  option: ComboboxOption;
  selected: boolean;
  active: boolean;
  onPress: () => void;
}

const mutedColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const ThemedChevronRight = withUnistyles(ChevronRight);
const ThemedArrowLeft = withUnistyles(ArrowLeft);
const opens = <ThemedChevronRight size={ICON_SIZE.sm} uniProps={mutedColor} />;
const back = <ThemedArrowLeft size={ICON_SIZE.sm} uniProps={mutedColor} />;

const themedIcons = new Map<string, ReturnType<typeof themeIcon>>();
function themeIcon(name: string) {
  return withUnistyles(isLucideIconName(name) ? pluginIconComponent(name) : Folder);
}
function StarterIcon({ icon, size }: { icon: string | undefined; size: number }): ReactElement {
  const name = lucideName(icon ?? "");
  const Icon = themedIcons.get(name) ?? themeIcon(name);
  themedIcons.set(name, Icon);
  return <Icon size={size} uniProps={mutedColor} />;
}

// Same box as a project's icon, so the label sits on the projects' rail.
function RowIcon({ icon }: { icon: string | undefined }): ReactElement {
  return (
    <View style={styles.iconBox}>
      <StarterIcon icon={icon} size={ICON_SIZE.md} />
    </View>
  );
}

/** The project trigger's icon while a starter's item is chosen, else null. */
export function starterTriggerIcon(choice: StarterChoice | null): ReactElement | null {
  return choice && <StarterIcon icon={choice.starter.icon} size={ICON_SIZE.sm} />;
}

function StarterRow({
  row,
  icon,
  starter,
}: {
  row: OptionRow & { disabled?: boolean };
  icon: string | undefined;
  /** The row is the starter itself, not an item. */
  starter?: boolean;
}): ReactElement {
  const leading = useMemo(() => <RowIcon icon={icon} />, [icon]);
  return (
    <ComboboxItem
      testID={row.option.id.replaceAll(":", "-")}
      label={row.option.label}
      description={row.option.description}
      selected={row.selected}
      active={row.active}
      disabled={row.disabled}
      onPress={row.onPress}
      leadingSlot={leading}
      trailingSlot={starter ? opens : undefined}
    />
  );
}

/** The project picker's row for a starter or one of its items, or null for any other option. */
export function renderStarterOption({
  starters,
  ...row
}: OptionRow & {
  disabled: boolean;
  starters: readonly WorkspaceStarter[];
}): ReactElement | null {
  const starter = starterForOption(starters, row.option.id);
  if (starter) {
    return (
      <View key={row.option.id}>
        <StarterRow row={row} icon={starter.icon} starter />
        {starter === starters.at(-1) ? <MenuSeparator /> : null}
      </View>
    );
  }
  const found = starterItemForOption(starters, row.option.id);
  return found ? <StarterRow key={row.option.id} row={row} icon={found.starter.icon} /> : null;
}

/** Turns the project picker into the list of a starter's items while one is open. */
export function useStarterPage({ list, shown, close }: StarterPickerState): Partial<ComboboxProps> {
  return useMemo(() => {
    const keepOpenOnSelect = (id: string) => starterForOption(list, id) !== undefined;
    if (!shown) return { keepOpenOnSelect };
    return {
      keepOpenOnSelect,
      page: shown.id,
      title: shown.title,
      options: starterItemRows(shown).map(({ option }) => option),
      searchPlaceholder: `Search ${shown.title}`,
      emptyText: shown.error ?? "Nothing to start here.",
      footer: (
        <ComboboxItem
          testID="ypaseo-starter-back"
          label="All projects"
          onPress={close}
          leadingSlot={back}
        />
      ),
    };
  }, [close, list, shown]);
}

const styles = StyleSheet.create((theme) => ({
  iconBox: {
    width: theme.iconSize.md,
    height: theme.iconSize.md,
    alignItems: "center",
    justifyContent: "center",
  },
}));
