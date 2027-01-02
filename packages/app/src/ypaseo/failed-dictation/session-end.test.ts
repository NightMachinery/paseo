import { DictationStreamError } from "@getpaseo/client";
import { describe, expect, it } from "vitest";
import { DictationRecordingKeeper } from "@/dictation/recordings/keeper";
import {
  createDictationStoreHarness,
  dictationStatusOf,
  whenDictationStatus,
} from "@/test-utils/dictation-store-harness";
import { createFakeDictationDaemon } from "@/test-utils/fake-dictation-daemon";

// YPaseo fork: see YPASEO.md (a failed dictation stays in the message).
describe("a dictation whose transcription fails", () => {
  it("hands its recording to the draft, ends, and frees the microphone for the next", async () => {
    let attempts = 0;
    const daemon = createFakeDictationDaemon({
      finishDictationStream: async (dictationId) => {
        attempts += 1;
        if (attempts === 1) {
          throw new DictationStreamError("Speech service said no", { retryable: false });
        }
        return { dictationId, text: "second" };
      },
    });
    const failed: Array<{ draftKey: string; id: string }> = [];
    const { store, drafts, record } = createDictationStoreHarness(daemon, {
      recordingHistory: {
        createKeeper: (onSaveFailed) =>
          new DictationRecordingKeeper({
            store: { save: async () => {}, setOutcome: async () => {} },
            createId: () => "recording-1",
            now: () => 0,
            onSaveFailed,
          }),
        appendFailedToDraft: (draftKey, recording) => {
          failed.push({ draftKey, id: recording.id });
        },
      },
    });

    await record("A", new Uint8Array([1, 2, 3, 4]));
    await whenDictationStatus(store, "A", "idle");
    expect(failed).toEqual([{ draftKey: "A", id: "recording-1" }]);
    expect(drafts.size).toBe(0);

    await record("B", new Uint8Array([5, 6, 7, 8]));
    await whenDictationStatus(store, "B", "idle");
    expect(drafts.get("B")).toBe("second");
    expect(dictationStatusOf(store, "A")).toBe("idle");
  });
});
