/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepLateWords, useWithWords } from "./late-words";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const clip = (id: string): UploadedFileAttachment => ({
  type: "uploaded_file",
  role: "audio",
  id,
  fileName: "voice.wav",
  mimeType: "audio/wav",
  size: 1,
  path: `/uploads/${id}/voice.wav`,
  wordsLater: true,
});
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1000));
const readsNothing = () => ({ readFile: vi.fn().mockRejectedValue(new Error("No such file")) });

it("shows the words of a recording made here, and saves them although the host was away", async () => {
  const host = readsNothing();
  const saveVoiceWords = vi
    .fn(async (_: { path: string; words: string }) => undefined)
    .mockRejectedValueOnce(new Error("Disconnected"));
  let transcribed!: (words: string) => void;
  const words = new Promise<string>((resolve) => (transcribed = resolve));
  const recording = clip("here");
  void keepLateWords({ saveVoiceWords }, recording, words);
  const sent = [recording, clip("other")];
  const { result } = renderHook(() => useWithWords(host, sent));
  expect(result.current[0]).toEqual(recording);

  transcribed("Take the red one.");
  await seconds(3);
  const { wordsLater: _, ...settled } = recording;
  expect(result.current[0]).toEqual({ ...settled, transcript: "Take the red one." });
  expect(result.current[1]).toEqual(sent[1]);
  expect(saveVoiceWords).toHaveBeenCalledTimes(2);
  expect(saveVoiceWords).toHaveBeenLastCalledWith({
    path: recording.path,
    words: "Take the red one.",
  });
  // This device wrote them itself, so it asked only for the other one.
  const asked = host.readFile.mock.calls.map(([directory, name]) => `${directory}/${name}`);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((path) => path.includes("other"))).toBe(true);
});

it("asks the host for the words of a recording from another device", async () => {
  const host = readsNothing();
  const sent = [clip("there")];
  const { result } = renderHook(() => useWithWords(host, sent));
  await seconds(1);
  expect(result.current[0]).toMatchObject({ wordsLater: true });
  host.readFile.mockResolvedValue({ bytes: new TextEncoder().encode("Guten Tag") });
  await seconds(10);
  expect(result.current[0]).toMatchObject({ transcript: "Guten Tag" });
});

it("stops waiting at some point", async () => {
  const sent = [clip("never")];
  const { result } = renderHook(() => useWithWords(readsNothing(), sent));
  await seconds(200);
  expect(result.current[0]).not.toHaveProperty("wordsLater");
  expect(result.current[0]).not.toHaveProperty("transcript");
});

it("leaves everything else alone", () => {
  const sent = [{ ...clip("done"), wordsLater: undefined, transcript: "Ja" }];
  const { result } = renderHook(() => useWithWords(readsNothing(), sent));
  expect(result.current).toBe(sent);
});
