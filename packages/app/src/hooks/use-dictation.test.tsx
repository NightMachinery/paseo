/** @vitest-environment jsdom */
import { Buffer } from "buffer";
import { act, renderHook } from "@testing-library/react";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DictationAudioSourceConfig } from "./use-dictation-audio-source.types";
import { useDictation, type UseDictationOptions } from "./use-dictation";

const audioSource = vi.hoisted(() => ({
  config: null as DictationAudioSourceConfig | null,
  start: async (): Promise<void> => undefined,
  stops: 0,
}));

vi.mock("@/hooks/use-dictation-audio-source", () => ({
  useDictationAudioSource: (config: DictationAudioSourceConfig) => {
    audioSource.config = config;
    return {
      start: () => audioSource.start(),
      stop: async () => {
        audioSource.stops += 1;
      },
      volume: 0,
      isPaused: false,
    };
  },
}));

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
  isConnected = true;
  transcript = "";
  finishes: Array<{ dictationId: string; finalSeq: number }> = [];
  private readonly rawListeners = new Set<(message: SessionOutboundMessage) => void>();

  async startDictationStream(): Promise<void> {}

  sendDictationStreamChunk(dictationId: string, seq: number): void {
    const ack = { type: "dictation_stream_ack", payload: { dictationId, ackSeq: seq } };
    for (const listener of this.rawListeners) {
      listener(ack as SessionOutboundMessage);
    }
  }

  async finishDictationStream(dictationId: string, finalSeq: number) {
    this.finishes.push({ dictationId, finalSeq });
    return { dictationId, text: this.transcript };
  }

  cancelDictationStream(): void {}

  subscribeRawMessages(handler: (message: SessionOutboundMessage) => void): () => void {
    this.rawListeners.add(handler);
    return () => this.rawListeners.delete(handler);
  }

  subscribeConnectionStatus(): () => void {
    return () => undefined;
  }

  on(): () => void {
    return () => undefined;
  }
}

function renderDictation(client: FakeDictationClient, options: Partial<UseDictationOptions> = {}) {
  const onTranscript = vi.fn();
  const view = renderHook(() =>
    useDictation({
      client: client as unknown as UseDictationOptions["client"],
      onTranscript,
      ...options,
    }),
  );
  return { view, onTranscript };
}

async function record(view: ReturnType<typeof renderDictation>["view"], segments: string[]) {
  await act(async () => {
    await view.result.current.startDictation();
  });
  await act(async () => {
    for (const segment of segments) {
      audioSource.config?.onPcmSegment(segment);
    }
  });
  await act(async () => {
    await view.result.current.confirmDictation();
  });
}

describe("useDictation empty results", () => {
  beforeEach(() => {
    audioSource.config = null;
  });

  it("explains a silent recording and keeps its audio for retry", async () => {
    const client = new FakeDictationClient();
    const { view, onTranscript } = renderDictation(client);

    await record(view, [pcm16Base64([0, 40, -60]), pcm16Base64([10, -20, 0])]);

    expect(view.result.current.status).toBe("empty");
    expect(view.result.current.emptyReason).toBe("silent-audio");
    expect(onTranscript).not.toHaveBeenCalled();

    client.transcript = "hello there";
    await act(async () => {
      await view.result.current.retryFailedDictation();
    });

    expect(client.finishes.map((finish) => finish.finalSeq)).toEqual([1, 1]);
    expect(onTranscript).toHaveBeenCalledWith("hello there", expect.anything());
    expect(view.result.current.status).toBe("idle");
    expect(view.result.current.emptyReason).toBeNull();
  });

  it("says when audible speech produced no text", async () => {
    const client = new FakeDictationClient();
    const { view } = renderDictation(client);

    await record(view, [pcm16Base64([0, 9000, -12000])]);

    expect(view.result.current.status).toBe("empty");
    expect(view.result.current.emptyReason).toBe("no-speech");
  });

  it("says when the microphone delivered no audio", async () => {
    const client = new FakeDictationClient();
    const { view } = renderDictation(client);

    await record(view, []);

    expect(view.result.current.status).toBe("empty");
    expect(view.result.current.emptyReason).toBe("no-audio");
    expect(client.finishes).toEqual([]);
  });

  it("clears the empty result when dismissed", async () => {
    const client = new FakeDictationClient();
    const { view } = renderDictation(client);

    await record(view, [pcm16Base64([5, 5])]);
    act(() => {
      view.result.current.discardFailedDictation();
    });

    expect(view.result.current.status).toBe("idle");
    expect(view.result.current.emptyReason).toBeNull();
  });
});

describe("useDictation saved recordings", () => {
  beforeEach(async () => {
    audioSource.config = null;
    for (const recording of await recordings.store!.list()) {
      await recordings.store!.remove(recording.id);
    }
  });

  it("keeps an empty result's audio and updates the same entry after retry", async () => {
    const client = new FakeDictationClient();
    const { view } = renderDictation(client);
    const segments = [pcm16Base64([0, 40]), pcm16Base64([-30, 10])];

    await record(view, segments);

    const [saved] = await savedRecordings();
    expect(saved.outcome).toEqual({ kind: "empty", reason: "silent-audio" });
    expect(await recordings.store!.loadSegments(saved.id)).toEqual(segments);

    client.transcript = "second try";
    await act(async () => {
      await view.result.current.retryFailedDictation();
    });

    expect(await savedRecordings()).toEqual([
      { ...saved, outcome: { kind: "transcribed", text: "second try" } },
    ]);
  });

  it("does not keep a recording the user cancelled", async () => {
    const { view } = renderDictation(new FakeDictationClient());
    await act(async () => {
      await view.result.current.startDictation();
    });
    act(() => {
      audioSource.config?.onPcmSegment(pcm16Base64([9000]));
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
    const { view, onTranscript } = renderDictation(new FakeDictationClient(), {
      takesRecording: true,
    });

    await record(view, [audible]);

    expect(view.result.current.status).toBe("idle");
    expect(onTranscript).toHaveBeenCalledWith("", {
      requestId: expect.any(String),
      segments: [audible],
    });
  });

  it("keeps back a silent one", async () => {
    const { view, onTranscript } = renderDictation(new FakeDictationClient(), {
      takesRecording: true,
    });

    await record(view, [pcm16Base64([0, 40, -60])]);

    expect(view.result.current.emptyReason).toBe("silent-audio");
    expect(onTranscript).not.toHaveBeenCalled();
  });
});

describe("useDictation that hands over a recording before its words", () => {
  const first = pcm16Base64([0, 9000, -9000]);
  const second = pcm16Base64([0, 8000, -8000]);
  beforeEach(async () => {
    for (const { id } of await recordings.store!.list()) await recordings.store!.remove(id);
  });

  function renderEarly(client: FakeDictationClient) {
    const onRecording = vi.fn<NonNullable<UseDictationOptions["onRecording"]>>();
    const options = { takesRecording: true, beforeWords: true, onRecording };
    return { ...renderDictation(client, options), onRecording };
  }

  it("is ready for the next one while the first is transcribed", async () => {
    const client = new FakeDictationClient();
    const answers: ((text: string) => void)[] = [];
    client.finishDictationStream = (dictationId) =>
      new Promise((resolve) => answers.push((text) => resolve({ dictationId, text })));
    const { view, onTranscript, onRecording } = renderEarly(client);

    await record(view, [first]);
    expect(view.result.current).toMatchObject({ status: "idle", isProcessing: false });
    await record(view, [second]);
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
      throw new Error("The speech service is off");
    };
    const { view, onRecording } = renderEarly(client);
    await record(view, [first]);
    expect(await onRecording.mock.calls[0]![0].words).toBe("");
    expect(view.result.current).toMatchObject({ status: "idle", error: null });
    expect(await savedRecordings()).toMatchObject([
      { outcome: { kind: "failed", error: "The speech service is off" } },
    ]);
  });

  it("keeps back a silent one", async () => {
    const { view, onRecording } = renderEarly(new FakeDictationClient());
    await record(view, [pcm16Base64([0, 40, -60])]);
    expect(view.result.current.emptyReason).toBe("silent-audio");
    expect(onRecording).not.toHaveBeenCalled();
  });
});

describe("useDictation while the microphone opens", () => {
  let opened: () => void;
  beforeEach(() => {
    audioSource.stops = 0;
    audioSource.start = () => new Promise<void>((resolve) => (opened = resolve));
  });
  afterEach(() => {
    audioSource.start = async () => undefined;
  });

  it("shows the recorder at once, and the first sound before its segment is full", async () => {
    const { view } = renderDictation(new FakeDictationClient());
    await act(async () => void view.result.current.startDictation());
    expect(view.result.current).toMatchObject({
      status: "recording",
      isRecording: false,
      isHearingSilence: true,
    });

    await act(async () => opened());
    await act(async () => audioSource.config?.onPeak?.(9000));
    expect(view.result.current).toMatchObject({ isRecording: true, isHearingSilence: false });
  });

  it("can be canceled", async () => {
    const { view } = renderDictation(new FakeDictationClient());
    await act(async () => void view.result.current.startDictation());
    await act(async () => view.result.current.cancelDictation());
    expect(view.result.current.status).toBe("idle");

    await act(async () => opened());
    expect(view.result.current).toMatchObject({ status: "idle", isRecording: false });
    expect(audioSource.stops).toBe(1);
  });
});
