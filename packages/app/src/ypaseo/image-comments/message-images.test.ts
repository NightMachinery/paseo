import { describe, expect, it } from "vitest";
import type { AttachmentMetadata, UserComposerAttachment } from "@/attachments/types";
import { commentsInMessage, isInMessage, putComments, withoutImage } from "./message-images";
import { refuseLostComments } from "./refuse-lost-comments";

const image = (id: string): AttachmentMetadata => ({
  id,
  mimeType: "image/png",
  storageType: "web-indexeddb",
  storageKey: id,
  createdAt: 1,
});
const comments = { whole: "too dark" };
const other: UserComposerAttachment = { kind: "image", metadata: image("other") };
const fromQueue: UserComposerAttachment = {
  kind: "agent_attachment",
  attachment: {
    type: "uploaded_file",
    role: "image",
    id: "up:1",
    fileName: "a.png",
    mimeType: "image/png",
    size: 3,
    path: "/uploads/a.png",
  },
} as UserComposerAttachment;

describe("the images of a message", () => {
  it("takes an image in with its first comment, and not without one", () => {
    expect(putComments([other], image("new"), null)).toEqual([other]);
    expect(putComments([other], image("new"), comments)).toEqual([
      other,
      { kind: "image", metadata: { ...image("new"), comments } },
    ]);
  });

  it("changes and clears the comments of an image that is there", () => {
    const commented = putComments([other], image("other"), comments);
    expect(commented).toHaveLength(1);
    expect(commentsInMessage(commented, image("other"))).toEqual(comments);
    expect(putComments(commented, image("other"), null)).toEqual([other]);
    expect(withoutImage(commented, image("other"))).toEqual([]);
  });

  it("does not send the comments an image was sent with before again", () => {
    const sentBefore = { ...image("again"), comments: { whole: "old" } };
    const [added] = putComments([], sentBefore, comments);
    expect(added).toMatchObject({ metadata: { comments } });
  });

  it("knows an image that came back from the queue by the host's name for it", () => {
    const shown = image("daemon-upload-host-up_1");
    expect(isInMessage([fromQueue], shown)).toBe(true);
    const commented = putComments([fromQueue], shown, comments);
    expect(commented).toHaveLength(1);
    expect(commentsInMessage(commented, shown)).toEqual(comments);
    expect(isInMessage([fromQueue], image("daemon-upload-host-up_2"))).toBe(false);
  });
});

describe("a host that does not know comments on images", () => {
  const host = (imageComments?: boolean) => ({
    getLastServerInfoMessage: () => ({ features: { imageComments } }),
  });

  it("refuses the message instead of losing them", () => {
    const images = [{ ...image("a"), comments }];
    expect(() => refuseLostComments({ client: host(), images })).toThrow(/Update YPaseo/);
    expect(() => refuseLostComments({ client: host(true), images })).not.toThrow();
    expect(() => refuseLostComments({ client: host(), images: [image("a")] })).not.toThrow();
  });
});
