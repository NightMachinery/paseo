import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PortalProvider } from "@gorhom/portal";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { createActivePromptPublisher } from "@/agent-stream/chat-outline/model";
import type { ChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";
import type { NearBottom } from "@/agent-stream/near-bottom";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { PromptPill, type PromptPillProps } from "./prompt-pill";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// A chat pane narrower than the outline rail's minimum width.
const PANE_STYLE = { position: "relative", width: 420, height: 360 } as const;

let root: Root;
let host: HTMLDivElement;

function createNearBottom(initial: boolean): NearBottom {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => value,
  };
}

const prompts = [
  { seq: 4, timestamp: "2026-12-14T09:00:00.000Z", preview: "Fix the login bug on Android" },
  { seq: 12, timestamp: "2026-12-14T09:10:00.000Z", preview: "Add tests for the login flow" },
  { seq: 30, timestamp: "2026-12-14T09:20:00.000Z", preview: "Write the release notes" },
  { seq: 41, timestamp: "2026-12-14T09:30:00.000Z", preview: "Bump the version and tag it" },
];

function createOutline() {
  const activePrompt = createActivePromptPublisher();
  const jumpToPrompt = vi.fn<(seq: number) => void>();
  const outline: ChatOutline = {
    prompts,
    activePrompt,
    jumpToPrompt,
    reportReadingPosition: () => undefined,
    pendingJumpSeq: null,
  };
  return { outline, activePrompt, jumpToPrompt };
}

function render(props: PromptPillProps) {
  act(() =>
    root.render(
      <PortalProvider>
        <CoreRegistriesProvider>
          <div style={PANE_STYLE}>
            <PromptPill {...props} />
          </div>
        </CoreRegistriesProvider>
      </PortalProvider>,
    ),
  );
}

function byTestId(testId: string): HTMLElement | null {
  return document.querySelector(`[data-testid="${testId}"]`);
}

async function click(element: HTMLElement | null) {
  expect(element).not.toBeNull();
  await act(async () => {
    element?.click();
    await Promise.resolve();
  });
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  // A desktop window with a narrow chat pane: the rail is off for the pane, the pill takes over.
  await page.viewport(1280, 800);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("PromptPill on a narrow web pane", () => {
  it("shows only once the reader leaves the end, and never beside the rail", () => {
    const { outline } = createOutline();
    const nearBottom = createNearBottom(true);
    const base = {
      outline,
      outlineEnabled: true,
      railShown: false,
      nearBottom,
      isTimelineDetached: false,
      bottomOffset: 16,
    };
    render(base);
    expect(byTestId("prompt-pill")).toBeNull();

    act(() => nearBottom.set(false));
    expect(byTestId("prompt-pill")).not.toBeNull();

    render({ ...base, railShown: true });
    expect(byTestId("prompt-pill")).toBeNull();

    render({ ...base, outlineEnabled: false });
    expect(byTestId("prompt-pill")).toBeNull();
  });

  it("counts the prompt being read and steps to its neighbours", async () => {
    const { outline, activePrompt, jumpToPrompt } = createOutline();
    render({
      outline,
      outlineEnabled: true,
      railShown: false,
      nearBottom: createNearBottom(false),
      isTimelineDetached: false,
      bottomOffset: 16,
    });
    act(() => activePrompt.publish(30));
    expect(byTestId("prompt-pill-counter")?.textContent).toBe("3/4");

    await click(byTestId("prompt-pill-previous"));
    expect(jumpToPrompt).toHaveBeenLastCalledWith(12);

    act(() => activePrompt.publish(41));
    expect(byTestId("prompt-pill-counter")?.textContent).toBe("4/4");
    await click(byTestId("prompt-pill-next"));
    expect(jumpToPrompt).toHaveBeenCalledTimes(1);
  });

  it("shows a jump still loading and steps on from it", async () => {
    const { outline, activePrompt, jumpToPrompt } = createOutline();
    const props = {
      outline,
      outlineEnabled: true,
      railShown: false,
      nearBottom: createNearBottom(false),
      isTimelineDetached: false,
      bottomOffset: 16,
    };
    render(props);
    act(() => activePrompt.publish(41));
    render({ ...props, outline: { ...outline, pendingJumpSeq: 12 } });
    expect(byTestId("prompt-pill-counter")?.textContent).toBe("2/4");
    expect(byTestId("prompt-pill-counter")?.querySelector('[role="progressbar"]')).not.toBeNull();

    await click(byTestId("prompt-pill-previous"));
    expect(jumpToPrompt).toHaveBeenLastCalledWith(4);
  });

  it("lists, filters and jumps from the prompt sheet", async () => {
    const { outline, activePrompt, jumpToPrompt } = createOutline();
    render({
      outline,
      outlineEnabled: true,
      railShown: false,
      nearBottom: createNearBottom(false),
      isTimelineDetached: false,
      bottomOffset: 16,
    });
    act(() => activePrompt.publish(12));

    await click(byTestId("prompt-pill-counter"));
    await vi.waitFor(() => expect(byTestId("prompt-list-row-4")).not.toBeNull());
    const listedNumbers = () =>
      Array.from(document.querySelectorAll('[data-testid^="prompt-list-row-"]')).map((row) =>
        row.getAttribute("data-testid")?.slice("prompt-list-row-".length),
      );
    expect(listedNumbers()).toEqual(["4", "3", "2", "1"]);
    await click(byTestId("prompt-list-sort"));
    await vi.waitFor(() => expect(listedNumbers()).toEqual(["1", "2", "3", "4"]));
    expect(byTestId("prompt-list-row-2")?.getAttribute("aria-label")).toBe(
      "Prompt 2, being read: Add tests for the login flow",
    );
    expect(byTestId("prompt-list-row-1")?.getAttribute("aria-label")).toBe(
      "Prompt 1: Fix the login bug on Android",
    );

    const filter = byTestId("prompt-list-filter") as HTMLInputElement | null;
    expect(filter).not.toBeNull();
    await page.elementLocator(filter!).fill("login");
    await vi.waitFor(() => expect(byTestId("prompt-list-row-3")).toBeNull());
    expect(byTestId("prompt-list-row-1")).not.toBeNull();
    expect(byTestId("prompt-list-row-2")).not.toBeNull();

    await click(byTestId("prompt-list-row-1"));
    expect(jumpToPrompt).toHaveBeenLastCalledWith(4);
  });
});
