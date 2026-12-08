import { afterEach, describe, expect, it } from "vitest";
import { DaemonConnectionError } from "@getpaseo/client/internal/daemon-client";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import type { ComposerSendClient, MessageSubmissionWriter } from "@/composer/actions";
import { clearAsyncStorageStub } from "../../../test-stubs/async-storage";
import { classifySendError, sendOutboxEntry } from "./delivery";
import type { OutboxEntry } from "./model";
import { resetMessageOutboxForTests } from "./store";

afterEach(() => {
  resetMessageOutboxForTests();
  clearAsyncStorageStub();
});

describe("classifySendError", () => {
  it("keeps a lost connection or a timeout unknown", () => {
    expect(classifySendError(new DaemonConnectionError("Connection lost")).kind).toBe("unknown");
    expect(
      classifySendError(
        new DaemonConnectionError("Timeout waiting for message", "DAEMON_REQUEST_TIMEOUT"),
      ).kind,
    ).toBe("unknown");
  });

  it("reads a host that cannot account for an earlier attempt as uncertain", () => {
    expect(classifySendError(new Error("agent_request_outcome_unknown"))).toMatchObject({
      kind: "failed",
      failure: "uncertain",
    });
    expect(classifySendError(new Error("agent_request_key_conflict"))).toMatchObject({
      kind: "failed",
      failure: "uncertain",
    });
  });

  it("reads any other answer as a refusal", () => {
    expect(classifySendError(new Error("Unknown agent 'x'"))).toEqual({
      kind: "failed",
      failure: "rejected",
      error: "Unknown agent 'x'",
    });
  });
});

describe("sendOutboxEntry", () => {
  const uploaded: UploadedFileAttachment = {
    type: "uploaded_file",
    id: "upload-1",
    fileName: "shot.png",
    mimeType: "image/png",
    size: 3,
    path: "/uploads/shot.png",
    role: "image",
  };
  const submission: MessageSubmissionWriter = {
    begin: () => undefined,
    accept: () => undefined,
    reject: () => "rejected",
  };

  it("resends the images the host first received instead of uploading them again", async () => {
    const calls: Array<{ messageId: string; attachments: unknown[] }> = [];
    let uploads = 0;
    const client: ComposerSendClient = {
      sendAgentMessage: async (_agentId, _text, options) => {
        calls.push({ messageId: options.messageId, attachments: options.attachments });
        return {};
      },
      uploadFile: async () => {
        uploads += 1;
        return { requestId: "r", file: null, error: "must not upload" };
      },
      getLastServerInfoMessage: () => ({ features: { uploadedImageAttachments: true } }),
    };
    const entry: OutboxEntry = {
      serverId: "server",
      agentId: "agent",
      messageId: "m1",
      text: "look",
      wire: {
        images: [
          {
            id: "local-1",
            mimeType: "image/png",
            storageType: "web-indexeddb",
            storageKey: "local-1",
            createdAt: 1,
          },
        ],
        attachments: [],
      },
      uploadedImages: [uploaded],
      mode: { kind: "queue" },
      createdAt: 1,
      state: "sending",
    };

    expect(await sendOutboxEntry(entry, { client, submission })).toEqual({ kind: "delivered" });
    expect(uploads).toBe(0);
    expect(calls).toEqual([{ messageId: "m1", attachments: [uploaded] }]);
  });
});
