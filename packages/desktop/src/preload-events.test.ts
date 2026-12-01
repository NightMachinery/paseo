import { EventEmitter } from "node:events";
import { expect, test, vi } from "vitest";

const electron = vi.hoisted(() => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: undefined as EventEmitter | undefined,
  webUtils: {},
}));
vi.mock("electron", () => electron);

test("routes concurrent browser new-tab subscriptions through one IPC listener and disposes it", async () => {
  const ipc = new EventEmitter();
  electron.ipcRenderer = ipc;
  await import("./preload.js");
  const [, desktop] = electron.contextBridge.exposeInMainWorld.mock.calls[0]!;
  const event = "browser-new-tab-request";
  const channel = `paseo:event:${event}`;
  const handlers = Array.from({ length: 11 }, () => vi.fn());
  const disposers = await Promise.all(handlers.map((handler) => desktop.events.on(event, handler)));
  expect(ipc.listenerCount(channel)).toBe(1);

  const payload = { sourceBrowserId: "source", url: "https://example.com" };
  ipc.emit(channel, {}, payload);
  for (const handler of handlers) expect(handler).toHaveBeenCalledExactlyOnceWith(payload);

  disposers[0]!();
  disposers[0]!();
  ipc.emit(channel, {}, payload);
  expect(handlers[0]).toHaveBeenCalledTimes(1);
  expect(handlers[1]).toHaveBeenCalledTimes(2);

  for (const dispose of disposers.slice(1)) dispose();
  expect(ipc.listenerCount(channel)).toBe(0);
  const resubscribe = vi.fn();
  const dispose = await desktop.events.on(event, resubscribe);
  ipc.emit(channel, {}, payload);
  expect(resubscribe).toHaveBeenCalledExactlyOnceWith(payload);
  dispose();
  expect(ipc.listenerCount(channel)).toBe(0);
});
