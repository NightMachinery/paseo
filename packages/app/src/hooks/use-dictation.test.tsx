import { DictationStreamError } from "@getpaseo/client";
/** @vitest-environment jsdom */
import { Buffer } from "buffer";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDictationStoreHarness,
  dictationTarget,
  whenDictationStatus,
} from "@/test-utils/dictation-store-harness";
import { createFakeDictationDaemon } from "@/test-utils/fake-dictation-daemon";
import { DictationRecordingKeeper } from "@/dictation/recordings/keeper";
import { useDictation } from "./use-dictation";

const recordings = vi.hoisted(() => ({
  store: null as import("@/dictation/recordings").DictationRecordingStore | null,
}));

vi.mock("@/dictation/recordings", async () => {
  const { createDictationRecordingStore } = await import("@/dictation/recordings/store");
  type Recording = import("@/dictation/recordings").DictationRecording;
  const metadata = new Map<string, Recording>();
  const audio = new Map<string, string[]>();
  recordings.store = createDictationRecordingStore({
    listMetadata: async () => [...metadata.values()],
    writeRecording: async (recording, segments) => {
      audio.set(recording.id, segments);
      metadata.set(recording.id, recording);
    },
    updateMetadata: async (id, update) => {
      const current = metadata.get(id);
      if (!current) return false;
      metadata.set(id, update(current));
      return true;
    },
    readSegments: async (id) => audio.get(id) ?? null,
    remove: async (id) => {
      metadata.delete(id);
      audio.delete(id);
    },
    removeUnfinished: async () => undefined,
  });
  return { getDictationRecordingStore: () => recordings.store };
});

async function savedRecordings() {
  // Saves and outcome updates run after the hook's state settles.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return recordings.store!.list();
}

function pcm16Base64(samples: number[]): string {
  const bytes = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => bytes.writeInt16LE(sample, index * 2));
  return bytes.toString("base64");
}

class FakeDictationClient {
  transcript = "";
  finishes: Array<{ dictationId: string; finalSeq: number }> = [];
  finishDictationStream = async (dictationId: string, _finalSeq: number) => ({
    dictationId,
    text: this.transcript,
  });
  readonly daemon = createFakeDictationDaemon({
    finishDictationStream: (dictationId, finalSeq) => {
      this.finishes.push({ dictationId, finalSeq });
      return this.finishDictationStream(dictationId, finalSeq);
    },
  });
}

let id = 0;
let nextStart: (() => Promise<void>) | undefined;

type VoiceReceiver = (recording: { segments: string[]; words: Promise<string> }) => void;
function renderDictation(
  client: FakeDictationClient,
  options: {
    takesRecording?: boolean;
    onRecording?: VoiceReceiver;
  } = {},
) {
  const target = dictationTarget("A");
  const { store, microphone } = createDictationStoreHarness(client.daemon, {
    recordingHistory: {
      createKeeper: (onSaveFailed) =>
        new DictationRecordingKeeper({
          store: recordings.store!,
          createId: () => String(++id),
          now: Date.now,
          onSaveFailed,
        }),
      appendFailedToDraft: () => undefined,
    },
  });
  if (nextStart) microphone.setNextStart(nextStart);
  const onTranscript = vi.fn();
  const detach = store.attachComposer(target, {
    isOnScreen: true,
    receiveTranscript: onTranscript,
    receiveRecording: options.takesRecording
      ? (recording) => options.onRecording?.(recording)
      : undefined,
  });
  const result = renderHook(() =>
    useDictation({ target, serverId: "host", muteAudioWhileDictating: false, store }),
  );
  const view = {
    ...result,
    unmount() {
      detach();
      result.unmount();
    },
  };
  return { view, microphone, onTranscript, store };
}

type Fixture = ReturnType<typeof renderDictation>;
function reason(fixture: Fixture): string | null {
  const status = fixture.view.result.current.status;
  return status.kind === "empty" ? (status.notice?.reason ?? null) : null;
}

async function record(fixture: Fixture, segments: string[]) {
  const { view, microphone } = fixture;
  await act(async () => view.result.current.startDictation());
  act(() => {
    for (const segment of segments) microphone.emitPcm(Buffer.from(segment, "base64"));
  });
  await act(async () => view.result.current.confirmDictation());
  await vi.waitFor(() => expect(view.result.current.status.kind).not.toBe("uploading"));
}
describe("useDictation empty results", () => {
  it("explains a silent recording and keeps its audio for retry", async () => {
    const client = new FakeDictationClient();
    const fixture = renderDictation(client);
    const { view, onTranscript } = fixture;

    await record(fixture, [pcm16Base64([0, 40, -60]), pcm16Base64([10, -20, 0])]);

    expect(view.result.current.status.kind).toBe("empty");
    expect(reason(fixture)).toBe("silent-audio");
    expect(onTranscript).not.toHaveBeenCalled();

    client.transcript = "hello there";
    await act(async () => {
      view.result.current.retryDictation();
      await whenDictationStatus(fixture.store, "A", "idle");
    });

    expect(client.finishes.map((finish) => finish.finalSeq)).toEqual([1, 1]);
    expect(onTranscript).toHaveBeenCalledWith("hello there", expect.anything());
    expect(view.result.current.status.kind).toBe("idle");
    expect(reason(fixture)).toBeNull();
  });

  it("says when audible speech produced no text", async () => {
    const client = new FakeDictationClient();
    const fixture = renderDictation(client);
    const { view } = fixture;

    await record(fixture, [pcm16Base64([0, 9000, -12000])]);

    expect(view.result.current.status.kind).toBe("empty");
    expect(reason(fixture)).toBe("no-transcript");
  });

  it("says when the microphone delivered no audio", async () => {
    const client = new FakeDictationClient();
    const fixture = renderDictation(client);
    const { view } = fixture;

    await record(fixture, []);

    expect(view.result.current.status.kind).toBe("empty");
    expect(reason(fixture)).toBe("no-audio");
    expect(client.finishes).toEqual([]);
  });

  it("clears the empty result when dismissed", async () => {
    const client = new FakeDictationClient();
    const fixture = renderDictation(client);
    const { view } = fixture;

    await record(fixture, [pcm16Base64([5, 5])]);
    await act(async () => view.result.current.cancelDictation());

    expect(view.result.current.status.kind).toBe("idle");
    expect(reason(fixture)).toBeNull();
  });
});

describe("useDictation saved recordings", () => {
  beforeEach(async () => {
    for (const recording of await recordings.store!.list()) {
      await recordings.store!.remove(recording.id);
    }
  });

  it("keeps an empty result's audio and updates the same entry after retry", async () => {
    const client = new FakeDictationClient();
    const fixture = renderDictation(client);
    const { view } = fixture;
    const segments = [pcm16Base64([0, 40]), pcm16Base64([-30, 10])];

    await record(fixture, segments);

    const [saved] = await savedRecordings();
    expect(saved.outcome).toEqual({ kind: "empty", reason: "silent-audio" });
    expect(await recordings.store!.loadSegments(saved.id)).toEqual(segments);

    client.transcript = "second try";
    await act(async () => {
      view.result.current.retryDictation();
      await whenDictationStatus(fixture.store, "A", "idle");
    });

    expect(await savedRecordings()).toEqual([
      { ...saved, outcome: { kind: "transcribed", text: "second try" } },
    ]);
  });

  it("does not keep a recording the user cancelled", async () => {
    const { view, microphone } = renderDictation(new FakeDictationClient());
    await act(async () => {
      await view.result.current.startDictation();
    });
    act(() => {
      microphone.emitPcm(Buffer.from(pcm16Base64([9000]), "base64"));
    });
    await act(async () => {
      await view.result.current.cancelDictation();
    });

    expect(await savedRecordings()).toEqual([]);
  });
});

describe("useDictation for a model that hears", () => {
  const audible = pcm16Base64([0, 9000, -9000]);

  it("hands over a recording without words", async () => {
    const onRecording = vi.fn<VoiceReceiver>();
    const fixture = renderDictation(new FakeDictationClient(), {
      takesRecording: true,
      onRecording,
    });
    const { view, onTranscript } = fixture;

    await record(fixture, [audible]);

    expect(view.result.current.status.kind).toBe("idle");
    expect(onRecording).toHaveBeenCalledWith({ words: expect.any(Promise), segments: [audible] });
    expect(onTranscript).not.toHaveBeenCalled();
  });

  it("keeps back a silent one", async () => {
    const onRecording = vi.fn<VoiceReceiver>();
    const fixture = renderDictation(new FakeDictationClient(), {
      takesRecording: true,
      onRecording,
    });
    const { onTranscript } = fixture;

    await record(fixture, [pcm16Base64([0, 40, -60])]);

    expect(reason(fixture)).toBe("silent-audio");
    expect(onTranscript).not.toHaveBeenCalled();
  });
});

describe("useDictation that hands over a recording before its words", () => {
  const first = pcm16Base64([0, 9000, -9000]);
  const second = pcm16Base64([0, 8000, -8000]);
  beforeEach(async () => {
    for (const saved of await recordings.store!.list()) await recordings.store!.remove(saved.id);
  });

  function renderEarly(client: FakeDictationClient) {
    const onRecording = vi.fn<VoiceReceiver>();
    const options = { takesRecording: true, beforeWords: true, onRecording };
    return { ...renderDictation(client, options), onRecording };
  }

  it("is ready for the next one while the first is transcribed", async () => {
    const client = new FakeDictationClient();
    const answers: ((text: string) => void)[] = [];
    client.finishDictationStream = (dictationId) =>
      new Promise((resolve) => answers.push((text) => resolve({ dictationId, text })));
    const fixture = renderEarly(client);
    const { view, onTranscript, onRecording } = fixture;

    await record(fixture, [first]);
    expect(view.result.current).toMatchObject({ status: { kind: "idle" } });
    await record(fixture, [second]);
    expect(onRecording.mock.calls.map(([{ segments }]) => segments)).toEqual([[first], [second]]);
    view.unmount();

    answers[1]!("two");
    answers[0]!(" one ");
    const words = onRecording.mock.calls.map(([recording]) => recording.words);
    expect(await Promise.all(words)).toEqual(["one", "two"]);
    expect(onTranscript).not.toHaveBeenCalled();
    const outcomes = (await savedRecordings()).map(({ outcome }) => outcome);
    expect(outcomes).toHaveLength(2);
    expect(outcomes).toContainEqual({ kind: "transcribed", text: "one" });
    expect(outcomes).toContainEqual({ kind: "transcribed", text: "two" });
  });

  it("gives no words when that fails, and keeps the recording for another try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const client = new FakeDictationClient();
    client.finishDictationStream = async () => {
      throw new DictationStreamError("The speech service is off", { retryable: false });
    };
    const fixture = renderEarly(client);
    const { view, onRecording } = fixture;
    await record(fixture, [first]);
    expect(await onRecording.mock.calls[0]![0].words).toBe("");
    expect(view.result.current).toMatchObject({ status: { kind: "idle" } });
    expect(await savedRecordings()).toMatchObject([
      { outcome: { kind: "failed", error: "The speech service is off" } },
    ]);
  });

  it("keeps back a silent one", async () => {
    const fixture = renderEarly(new FakeDictationClient());
    const { onRecording } = fixture;
    await record(fixture, [pcm16Base64([0, 40, -60])]);
    expect(reason(fixture)).toBe("silent-audio");
    expect(onRecording).not.toHaveBeenCalled();
  });
});

describe("useDictation while the microphone opens", () => {
  it("shows the recorder at once, and hears nothing yet", async () => {
    let opened!: () => void;
    nextStart = () => new Promise<void>((resolve) => (opened = resolve));
    const { view, microphone } = renderDictation(new FakeDictationClient());
    nextStart = undefined;
    let starting!: Promise<void>;
    act(() => {
      starting = view.result.current.startDictation();
    });
    expect(view.result.current).toMatchObject({
      status: { kind: "recording" },
      isHearingSilence: true,
    });

    opened();
    await act(async () => starting);
    act(() => microphone.emitPcm(Buffer.from(pcm16Base64([9000]), "base64")));
    expect(view.result.current).toMatchObject({
      status: { kind: "recording" },
      isHearingSilence: false,
    });
  });

  it("can be canceled before the microphone opens", async () => {
    let opened!: () => void;
    nextStart = () => new Promise<void>((resolve) => (opened = resolve));
    const { view } = renderDictation(new FakeDictationClient());
    nextStart = undefined;
    let starting!: Promise<void>;
    act(() => {
      starting = view.result.current.startDictation();
    });
    const cancelled = view.result.current.cancelDictation();
    opened();
    await act(async () => {
      await Promise.all([cancelled, starting]);
    });
    expect(view.result.current.status.kind).toBe("idle");
  });
});
