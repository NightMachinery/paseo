import { describe, expect, it } from "vitest";
import { createUserMessage, replaceWithCanonicalStream } from "@/types/stream";

// YPaseo fork: see YPASEO.md (voice messages).
describe("a message that is only a recording", () => {
  it("is still there when the app loads the chat again", () => {
    const spoken = createUserMessage({
      messageId: "msg_spoken",
      text: "",
      timestamp: new Date("2025-01-01T15:03:10Z"),
      attachments: [
        {
          type: "uploaded_file",
          role: "audio",
          id: "upload-1",
          fileName: "voice.wav",
          mimeType: "audio/wav",
          size: 1,
          path: "/uploads/upload-1/voice.wav",
        },
      ],
    });
    const { tail } = replaceWithCanonicalStream({
      previousTail: [],
      previousHead: [],
      canonical: [spoken],
      sendingClientMessageIds: [],
      preserveContinuity: true,
      canonicalCoverage: { epoch: "epoch-1", endSeq: 1 },
    });
    expect(tail).toEqual([spoken]);
  });
});
