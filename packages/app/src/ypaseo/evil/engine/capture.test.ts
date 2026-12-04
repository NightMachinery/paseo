import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginEvilCapture,
  cancelEvilCapture,
  currentEvilCapture,
  endEvilCapture,
  onEvilCaptureBegin,
  type EvilCapture,
} from "./capture";
import { useEvilUiStore } from "./store";

function fakeCapture(badge: string, owns: EventTarget | null = null) {
  const capture = {
    badge,
    onKey: vi.fn(() => true),
    onCancel: vi.fn(),
    contains: (target: EventTarget | null) => owns !== null && target === owns,
  } satisfies EvilCapture;
  return capture;
}

afterEach(() => {
  cancelEvilCapture();
});

describe("key capture", () => {
  it("publishes the active capture and its badge", () => {
    const capture = fakeCapture("HINTS");
    beginEvilCapture(capture);
    expect(currentEvilCapture()).toBe(capture);
    expect(useEvilUiStore.getState().captureBadge).toBe("HINTS");
    endEvilCapture(capture);
    expect(currentEvilCapture()).toBe(null);
    expect(useEvilUiStore.getState().captureBadge).toBe(null);
  });

  it("cancels the previous capture when another begins", () => {
    const first = fakeCapture("M-x");
    const second = fakeCapture("KEY?");
    beginEvilCapture(first);
    beginEvilCapture(second);
    expect(first.onCancel).toHaveBeenCalledTimes(1);
    expect(second.onCancel).not.toHaveBeenCalled();
    expect(currentEvilCapture()).toBe(second);
    expect(useEvilUiStore.getState().captureBadge).toBe("KEY?");
  });

  it("makes end a no-op for a capture that is not the active one, and idempotent", () => {
    const first = fakeCapture("M-x");
    const second = fakeCapture("HELP");
    beginEvilCapture(first);
    beginEvilCapture(second);
    endEvilCapture(first);
    expect(currentEvilCapture()).toBe(second);
    endEvilCapture(second);
    endEvilCapture(second);
    expect(currentEvilCapture()).toBe(null);
    expect(second.onCancel).not.toHaveBeenCalled();
  });

  it("calls onCancel once, even when cancelled again or from inside onCancel", () => {
    const capture = fakeCapture("M-x");
    capture.onCancel.mockImplementation(() => cancelEvilCapture());
    beginEvilCapture(capture);
    cancelEvilCapture();
    cancelEvilCapture();
    expect(capture.onCancel).toHaveBeenCalledTimes(1);
    expect(currentEvilCapture()).toBe(null);
  });

  it("stays open when focus or a click lands inside its own DOM", () => {
    const own = new EventTarget();
    const capture = fakeCapture("M-x", own);
    beginEvilCapture(capture);
    cancelEvilCapture(own);
    expect(currentEvilCapture()).toBe(capture);
    cancelEvilCapture(null);
    expect(capture.onCancel).toHaveBeenCalledTimes(1);
  });

  it("tells listeners when a capture begins", () => {
    const listener = vi.fn();
    const stop = onEvilCaptureBegin(listener);
    beginEvilCapture(fakeCapture("M-x"));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    beginEvilCapture(fakeCapture("HINTS"));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
