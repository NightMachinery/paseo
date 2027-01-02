// YPaseo fork: see YPASEO.md ("Prompt pill"). The sheet the pill's counter opens: every prompt
// you sent, numbered, with a two-line preview, the one being read marked, a filter box, and a
// sort toggle (newest first by default).
// Rows have one fixed height so the virtualized list can open scrolled to the current prompt.
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Keyboard,
  Platform,
  Text,
  View,
  type FlatList as NativeFlatList,
  type LayoutChangeEvent,
  type ListRenderItemInfo,
} from "react-native";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StyleSheet } from "react-native-unistyles";
import ArrowDownWideNarrow from "lucide-react-native/icons/arrow-down-wide-narrow";
import ArrowUpNarrowWide from "lucide-react-native/icons/arrow-up-narrow-wide";
import {
  AdaptiveModalSheet,
  FULL_SHEET_SNAP_POINTS,
  SHEET_HORIZONTAL_PADDING_SCALE,
  SheetHeaderIconButton,
  SheetHeaderSubtitle,
  type SheetHeader,
} from "@/components/adaptive-modal-sheet";
import { FlatList } from "@/components/ui/scroll-view";
import type { ChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";
import {
  DEFAULT_PROMPT_LIST_ORDER,
  filterPromptRows,
  orderPromptRows,
  promptListCenteredOffset,
  singleLinePreview,
  type PromptListOrder,
  type PromptListRow,
} from "./model";

const ROW_HEIGHT = 64;

/** How the list opens, fixed per opening and order. */
interface ListOpening {
  key: string;
  initialScrollIndex: number | undefined;
  contentOffset: { x: number; y: number } | undefined;
}
const NUMBER_COLUMN_WIDTH = 36;
const SELECTED_STATE = Object.freeze({ selected: true });
const UNSELECTED_STATE = Object.freeze({ selected: false });

export interface PromptListSheetProps {
  visible: boolean;
  outline: ChatOutline;
  /** The prompt being read when the sheet opened; the list opens scrolled to it. */
  openedAtSeq: number | null;
  /** Changes on every opening, so the list remounts at the opening position. */
  openKey: number;
  onClose: () => void;
}

function rowKey(row: PromptListRow): string {
  return String(row.prompt.seq);
}

function getItemLayout(_data: ArrayLike<PromptListRow> | null | undefined, index: number) {
  return { length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index };
}

export function PromptListSheet({
  visible,
  outline,
  openedAtSeq,
  openKey,
  onClose,
}: PromptListSheetProps) {
  const { prompts, activePrompt, jumpToPrompt } = outline;
  const activeSeq = useSyncExternalStore(activePrompt.subscribe, activePrompt.getActiveSeq);
  const [filter, setFilter] = useState("");
  // Kept while the pill can show, so a chosen order holds across openings.
  const [order, setOrder] = useState<PromptListOrder>(DEFAULT_PROMPT_LIST_ORDER);
  const rows = useMemo(
    () => orderPromptRows(filterPromptRows(prompts, filter), order),
    [prompts, filter, order],
  );
  const toggleOrder = useCallback(
    () => setOrder((current) => (current === "newest-first" ? "oldest-first" : "newest-first")),
    [],
  );
  const header = useMemo<SheetHeader>(
    () => ({
      title: "Your prompts",
      subtitle: (
        <SheetHeaderSubtitle
          text={`${prompts.length} in this chat, ${order === "newest-first" ? "newest" : "oldest"} first`}
        />
      ),
      actions: (
        <SheetHeaderIconButton
          icon={order === "newest-first" ? ArrowDownWideNarrow : ArrowUpNarrowWide}
          label={order === "newest-first" ? "Show oldest first" : "Show newest first"}
          onPress={toggleOrder}
          testID="prompt-list-sort"
        />
      ),
      search: {
        onChange: setFilter,
        placeholder: "Filter prompts",
        resetKey: visible ? "open" : "closed",
        testID: "prompt-list-filter",
      },
    }),
    [order, prompts.length, toggleOrder, visible],
  );
  const handleDismiss = useCallback(() => setFilter(""), []);
  const handleSelect = useCallback(
    (seq: number) => {
      // The filter's keyboard would stay up and, on native, lift the transcript with the composer,
      // so the landed prompt would sit behind the header.
      Keyboard.dismiss();
      onClose();
      jumpToPrompt(seq);
    },
    [jumpToPrompt, onClose],
  );
  // Opens with the prompt being read in the middle of the list. The offset needs the list's
  // height, so the list mounts once that is measured, already at the offset: no scroll animation
  // and no frame at the top. It is fixed once per opening and order (the list's key), so a later
  // height change (the filter's keyboard) or a typed filter does not move it.
  // Null until the first layout; a list that measures 0 tall still mounts, just not centred.
  const [listHeight, setListHeight] = useState<number | null>(null);
  const handleListLayout = useCallback((event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    setListHeight((current) =>
      current !== null && Math.abs(current - height) < 1 ? current : height,
    );
  }, []);
  const listKey = `${openKey}:${order}`;
  const [opening, setOpening] = useState<ListOpening | null>(null);
  if (listHeight !== null && opening?.key !== listKey) {
    const offset =
      filter === ""
        ? promptListCenteredOffset(rows, openedAtSeq, listHeight, ROW_HEIGHT)
        : undefined;
    setOpening({
      key: listKey,
      // The first row on screen sets the window rendered first; on native the exact offset comes
      // from contentOffset. Web's scroll view ignores contentOffset, and the list would then skip
      // its own initial scroll, so web opens at that first row instead.
      initialScrollIndex: offset === undefined ? undefined : Math.floor(offset / ROW_HEIGHT),
      contentOffset:
        offset === undefined || Platform.OS === "web" ? undefined : { x: 0, y: offset },
    });
  }
  const isOpeningReady = opening?.key === listKey;
  // A typed filter shows its matches from the first one, not wherever the full list was.
  const listRef = useRef<NativeFlatList<PromptListRow>>(null);
  useEffect(() => {
    if (filter !== "") listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [filter]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<PromptListRow>) => (
      <PromptListRowView
        row={item}
        isActive={item.prompt.seq === activeSeq}
        onSelect={handleSelect}
      />
    ),
    [activeSeq, handleSelect],
  );

  return (
    <AdaptiveModalSheet
      header={header}
      visible={visible}
      onClose={onClose}
      onDismiss={handleDismiss}
      scrollable={false}
      snapPoints={FULL_SHEET_SNAP_POINTS}
      desktopHeight="85%"
      contentStyle={styles.sheetBody}
      testID="prompt-list-sheet"
    >
      <View style={styles.list} onLayout={handleListLayout}>
        {rows.length === 0 ? <Text style={styles.empty}>No prompt matches the filter</Text> : null}
        {rows.length > 0 && isOpeningReady ? (
          <FlatList
            key={listKey}
            ref={listRef}
            data={rows}
            renderItem={renderItem}
            keyExtractor={rowKey}
            getItemLayout={getItemLayout}
            initialScrollIndex={opening.initialScrollIndex}
            contentOffset={opening.contentOffset}
            extraData={activeSeq}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            windowSize={7}
            testID="prompt-list"
          />
        ) : null}
      </View>
    </AdaptiveModalSheet>
  );
}

const PromptListRowView = memo(function PromptListRowView({
  row,
  isActive,
  onSelect,
}: {
  row: PromptListRow;
  isActive: boolean;
  onSelect: (seq: number) => void;
}) {
  const handlePress = useCallback(() => onSelect(row.prompt.seq), [onSelect, row.prompt.seq]);
  return (
    <PressHighlight
      style={isActive ? styles.rowActiveFull : styles.row}
      highlightStyle={styles.rowPressed}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`Prompt ${row.number}${isActive ? ", being read" : ""}: ${singleLinePreview(row.prompt.preview)}`}
      accessibilityState={isActive ? SELECTED_STATE : UNSELECTED_STATE}
      testID={`prompt-list-row-${row.number}`}
    >
      <Text style={[styles.number, isActive && styles.numberActive]}>{row.number}</Text>
      <Text style={styles.preview} numberOfLines={2}>
        {singleLinePreview(row.prompt.preview)}
      </Text>
    </PressHighlight>
  );
});

const styles = StyleSheet.create((theme) => ({
  // Rows own their horizontal rail, so the sheet's own inset is zeroed.
  sheetBody: {
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 0,
    gap: 0,
  },
  list: {
    flex: 1,
    minHeight: 0,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[SHEET_HORIZONTAL_PADDING_SCALE],
    borderLeftWidth: 3,
    borderLeftColor: "transparent",
  },
  rowActiveFull: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[SHEET_HORIZONTAL_PADDING_SCALE],
    borderLeftWidth: 3,
    backgroundColor: theme.colors.surface1,
    borderLeftColor: theme.colors.accent,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  number: {
    width: NUMBER_COLUMN_WIDTH,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  numberActive: {
    color: theme.colors.foreground,
    fontWeight: theme.fontWeight.medium,
  },
  preview: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  empty: {
    paddingHorizontal: theme.spacing[SHEET_HORIZONTAL_PADDING_SCALE],
    paddingVertical: theme.spacing[4],
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
}));
