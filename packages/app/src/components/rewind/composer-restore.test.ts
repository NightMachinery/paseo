// YPaseo fork: see YPASEO.md
import { createInstance } from "i18next";
import { en } from "@/i18n/resources/en";
import {
  requestConversationRewind,
  clearRewoundText,
  rewindConfirmation,
  rewindSummary,
  showUndo,
} from "@/ypaseo/rewind";
import { describe, expect, test } from "vitest";
import type { AttachmentMetadata } from "@/attachments/types";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import { splitComposerAttachmentsForSubmit } from "@/composer/attachments/submit";
import { composeRewoundAttachments } from "./composer-restore";
import { shouldRestoreComposerForRewindMode } from "./rewind-mode";

describe("shouldRestoreComposerForRewindMode", () => {
  test("restores only conversation-mutating rewind modes", () => {
    expect(shouldRestoreComposerForRewindMode("conversation")).toBe(true);
    expect(shouldRestoreComposerForRewindMode("files")).toBe(false);
    expect(shouldRestoreComposerForRewindMode("both")).toBe(true);
  });
});

// YPaseo fork: see YPASEO.md
describe("conversation rewind preview", () => {
  const preview = {
    messages: 27,
    minutes: 43,
    rows: 100,
    earlier: true,
    later: 0,
    token: "test",
    undoable: true,
  };
  test("explains earlier cuts and asks for an unavailable preview only for conversation modes", async () => {
    const i18n = createInstance();
    const t = await i18n.init({
      lng: "en",
      resources: { en: { translation: en } },
    });
    expect(rewindSummary(t, preview)).toBe("Removes 27 messages and 43 minutes of work.");
    expect(rewindConfirmation(t, "conversation", preview)).toContain("before the one you selected");
    expect(rewindConfirmation(t, "conversation", { ...preview, earlier: false })).toBeNull();
    expect(rewindConfirmation(t, "both", preview)).toContain("File changes cannot be undone.");
    expect(rewindConfirmation(t, "conversation", null)).toContain("could not check");
    expect(rewindConfirmation(t, "files", null)).toBeNull();
  });
  test.each([true, false])(
    "asks again with the wider count before a retry, consent %s",
    async (consent) => {
      const t = await createInstance().init({
        lng: "en",
        resources: { en: { translation: en } },
      });
      const calls: string[] = [];
      const questions: string[] = [];
      const applied = await requestConversationRewind({
        t,
        agentId: "agent",
        messageId: "message",
        mode: "conversation",
        preview: { ...preview, earlier: false, messages: 1, token: "exact" },
        confirm: async (message) => {
          questions.push(message);
          return consent;
        },
        client: {
          previewRewind: async () => preview,
          rewindAgent: async (agentId, _target, _mode, token) => {
            calls.push(token!.confirmation!);
            if (calls.length === 1)
              throw Object.assign(new Error("refused"), {
                name: "RewindWiderCutError",
                turnStopped: true,
              });
            return { requestId: "request", agentId, ok: true, error: null };
          },
        },
      });
      expect(applied).toBe(consent);
      expect(calls).toEqual(consent ? ["exact", "test"] : ["exact"]);
      expect(questions).toEqual([expect.stringContaining("27 messages")]);
      expect(questions[0]).toContain("turn was stopped");
    },
  );
  test("an exact rewind submits the original menu token even after streaming and steering", async () => {
    const t = await createInstance().init({ lng: "en", resources: { en: { translation: en } } });
    const calls: string[] = [];
    const result = await requestConversationRewind({
      agentId: "agent",
      messageId: "target",
      mode: "conversation",
      t,
      preview: { ...preview, messages: 1, rows: 2, earlier: false },
      confirm: async () => {
        throw new Error("unexpected confirmation");
      },
      client: {
        previewRewind: async () => {
          throw new Error("unexpected refresh");
        },
        rewindAgent: async (agentId, _target, _mode, token) => {
          calls.push(token!.confirmation!);
          return { requestId: "id", agentId, ok: true, error: null };
        },
      },
    });
    expect(result).toBe(true);
    expect(calls).toEqual([preview.token]);
  });
  test.each([
    { supportsKeep: true, keepCount: 3, expected: false },
    { supportsKeep: true, keepCount: 0, expected: true },
    { supportsKeep: false, keepCount: 3, expected: undefined },
  ])(
    "command center uses a dialog only for a supported choice ($supportsKeep, $keepCount)",
    async ({ supportsKeep, keepCount, expected }) => {
      const t = await createInstance().init({ lng: "en", resources: { en: { translation: en } } });
      const requests: Array<boolean | undefined> = [];
      let confirmed = false;
      await requestConversationRewind({
        t,
        agentId: "agent",
        messageId: "target",
        mode: "both",
        supportsKeep,
        confirm: async (message, keep) => {
          confirmed = true;
          expect(message).toContain("File changes cannot be undone.");
          expect(keep).toMatchObject({ checked: true, count: 3 });
          keep?.onChange(false);
          return true;
        },
        client: {
          previewRewind: async () => ({ ...preview, earlier: false, keepCount }),
          rewindAgent: async (agentId, _target, _mode, options) => {
            requests.push(options?.keepMessages);
            return { requestId: "id", agentId, ok: true, error: null };
          },
        },
      });
      expect(confirmed).toBe(supportsKeep && keepCount > 0);
      expect(requests).toEqual([expected]);
    },
  );
  test("a plain provider refusal never offers a wider cut", async () => {
    const t = await createInstance().init({
      lng: "en",
      resources: { en: { translation: en } },
    });
    await expect(
      requestConversationRewind({
        t,
        agentId: "agent",
        messageId: "message",
        mode: "conversation",
        preview: { ...preview, earlier: false },
        confirm: async () => {
          throw new Error("unexpected confirmation");
        },
        client: {
          previewRewind: async () => {
            throw new Error("unexpected preview");
          },
          rewindAgent: async () => {
            throw new Error("missing transcript");
          },
        },
      }),
    ).rejects.toThrow("missing transcript");
  });
  test("inline undo expires on a later prompt", () => {
    expect(showUndo(preview)).toBe(true);
    expect(showUndo({ ...preview, later: 1 })).toBe(false);
    expect(showUndo({ ...preview, undoable: false })).toBe(false);
    expect(showUndo(undefined)).toBe(false);
  });
  test("only clears the unedited text put there by this rewind", () => {
    expect(clearRewoundText("B", "B", "B")).toBe(true);
    expect(clearRewoundText("B", null, "B")).toBe(false);
    expect(clearRewoundText("B changed", "B", "B")).toBe(false);
    expect(clearRewoundText("B", "B", "A")).toBe(false);
  });
});

const image: AttachmentMetadata = {
  id: "image-1",
  mimeType: "image/png",
  storageType: "web-indexeddb",
  storageKey: "image-1",
  fileName: "screenshot.png",
  createdAt: 1,
};
const file: UploadedFileAttachment = {
  type: "uploaded_file",
  id: "file-1",
  fileName: "notes.txt",
  mimeType: "text/plain",
  size: 5,
  path: "/uploads/notes.txt",
};

describe("composeRewoundAttachments", () => {
  test("restores images and uploaded files ready for resubmission", () => {
    const restored = composeRewoundAttachments({
      text: "Review these",
      images: [image],
      attachments: [file],
    });
    expect(restored).toEqual([
      { kind: "image", metadata: image },
      { kind: "file", attachment: file },
    ]);
    expect(splitComposerAttachmentsForSubmit(restored)).toEqual({
      images: [image],
      attachments: [file],
    });
  });

  test("keeps a workspace file reference when resubmitting", () => {
    const reference = {
      type: "text",
      mimeType: "text/plain",
      title: "index.ts",
      text: "Workspace file: src/index.ts",
    } as const;
    const restored = composeRewoundAttachments({ text: "", attachments: [reference] });
    expect(splitComposerAttachmentsForSubmit(restored).attachments).toEqual([reference]);
  });

  test("restores an image-only message", () => {
    expect(
      composeRewoundAttachments({
        text: "",
        images: [image],
      }),
    ).toEqual([{ kind: "image", metadata: image }]);
  });

  test("keeps text-only messages free of attachments", () => {
    expect(
      composeRewoundAttachments({
        text: "hello",
      }),
    ).toEqual([]);
  });
});
