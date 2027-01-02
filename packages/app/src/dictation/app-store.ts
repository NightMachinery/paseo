import { useDraftStore } from "@/stores/draft-store";
import { generateMessageId } from "@/types/stream";
import { addFailedDictation } from "@/ypaseo/failed-dictation/token";
import { getDictationRecordingStore } from "./recordings";
import { DictationRecordingKeeper } from "./recordings/keeper";
import { outputMute } from "@/audio/output-mute";
import { saveLocalFile } from "@/utils/save-local-file";
import { appendTranscriptToDraft, subscribeHostClient } from "./app-bindings";
import { createDictationAudioSource } from "./audio-source";
import { createDictationStore } from "./store";

/** The dictations of this app. */
export const dictationStore = createDictationStore({
  createAudioSource: (config) => createDictationAudioSource(config),
  outputMute,
  saveLocalFile: (file) => saveLocalFile(file),
  subscribeHostClient,
  appendToDraft: appendTranscriptToDraft,
  recordingHistory: {
    createKeeper: (onSaveFailed) =>
      new DictationRecordingKeeper({
        store: getDictationRecordingStore(),
        createId: generateMessageId,
        now: Date.now,
        onSaveFailed,
      }),
    appendFailedToDraft: (draftKey, recording) =>
      useDraftStore.getState().updateDraftText({
        draftKey,
        update: (current) => addFailedDictation(current, recording),
      }),
  },
});
