import React from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { expect, it, vi } from "vitest";

// YPaseo fork: see YPASEO.md ("Rows that arrive in a hidden tab"). The phone's chat list
// (patches/@legendapp+list+3.7.1.patch) mounts in a tab that is not shown, gets rows there, and is
// shown afterwards. The rows must count towards the content height, or the footer lies over them,
// and the chat must open at its end however long it was hidden.
// LegendList measures rows the way it does on a phone only on the New Architecture.
vi.hoisted(() => {
  Object.assign(globalThis, { nativeFabricUIManager: {} });
});
const { LegendList } = await import("@legendapp/list/react-native");

interface Row {
  id: string;
  height: 88 | 43 | 54;
}

const LIST_STYLE = { flex: 1 };
const FOOTER = <View testID="footer" style={{ height: 60 }} />;
const keyExtractor = (row: Row) => row.id;
const ROW_STYLES = { 88: { height: 88 }, 43: { height: 43 }, 54: { height: 54 } };
const renderItem = ({ item }: { item: Row }) => (
  <View testID={`row-${item.id}`} style={ROW_STYLES[item.height]} />
);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function openedInHiddenTab(pauses: { beforeRows: number; beforeShow: number }) {
  const host = document.createElement("div");
  host.style.cssText =
    "display:none;flex-direction:column;width:300px;height:500px;position:absolute;left:0;top:0";
  document.body.appendChild(host);
  const root = createRoot(host);
  const render = (rows: Row[]) =>
    root.render(
      <LegendList
        data={rows}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        recycleItems={false}
        alignItemsAtEnd
        initialScrollAtEnd
        maintainVisibleContentPosition={false}
        ListFooterComponent={FOOTER}
        style={LIST_STYLE}
      />,
    );
  const rows: Row[] = Array.from({ length: 12 }, (_, index) => ({ id: `${index}`, height: 88 }));
  render(rows);
  await sleep(pauses.beforeRows);
  render([...rows, { id: "heartbeat", height: 43 }]);
  await sleep(pauses.beforeShow);
  render([...rows, { id: "heartbeat", height: 43 }, { id: "error", height: 54 }]);
  await sleep(pauses.beforeShow);
  host.style.display = "flex";
  await sleep(700);
  const bottom = host.querySelector('[data-testid="row-error"]')?.getBoundingClientRect().bottom;
  const top = host.querySelector('[data-testid="footer"]')?.getBoundingClientRect().top;
  const hostBottom = host.getBoundingClientRect().bottom;
  const footerBottom = host.querySelector('[data-testid="footer"]')?.getBoundingClientRect().bottom;
  root.unmount();
  host.remove();
  return {
    gapBeforeFooter: Math.round((top ?? Number.NaN) - (bottom ?? Number.NaN)),
    distanceFromEnd: Math.abs(Math.round((footerBottom ?? Number.NaN) - hostBottom)),
  };
}

it("opens at its end, above its footer, after rows arrived in a hidden tab", async () => {
  const pauses = [0, 50, 200].flatMap((beforeRows) =>
    [0, 50, 200].map((beforeShow) => ({ beforeRows, beforeShow })),
  );
  expect(await Promise.all(pauses.map(openedInHiddenTab))).toEqual(
    pauses.map(() => ({ gapBeforeFooter: 0, distanceFromEnd: 0 })),
  );
}, 10_000);
