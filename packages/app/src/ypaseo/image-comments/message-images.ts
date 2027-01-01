// YPaseo fork: see YPASEO.md (comments on images). The images of a message that is being written.
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import type { AttachmentMetadata, UserComposerAttachment } from "@/attachments/types";

type Commentable =
  | Extract<UserComposerAttachment, { kind: "image" }>
  | Extract<UserComposerAttachment, { kind: "agent_attachment" }>;

/** The host's copy of an image, as use-daemon-uploaded-image.ts names it on this device. */
const isCopyOf = (localId: string, uploadId: string) =>
  localId.startsWith("daemon-upload-") &&
  localId.endsWith(`-${uploadId.replace(/[^a-zA-Z0-9_-]/g, "_")}`);

/** Whether this attachment is that image, also when it came back from the queue. */
function isImage(attachment: { kind: string }, image: AttachmentMetadata): boolean {
  const { kind } = attachment;
  if (kind === "image") {
    return (attachment as Extract<Commentable, { kind: "image" }>).metadata.id === image.id;
  }
  if (kind !== "agent_attachment") return false;
  const wire = (attachment as Extract<Commentable, { kind: "agent_attachment" }>).attachment;
  return wire.type === "uploaded_file" && wire.role === "image" && isCopyOf(image.id, wire.id);
}

function commentsOf(attachment: UserComposerAttachment): ImageComments | undefined {
  if (attachment.kind === "image") return attachment.metadata.comments;
  if (attachment.kind !== "agent_attachment") return undefined;
  return attachment.attachment.type === "uploaded_file"
    ? attachment.attachment.comments
    : undefined;
}

export function commentsInMessage(
  attachments: readonly UserComposerAttachment[],
  image: AttachmentMetadata,
): ImageComments | undefined {
  const found = attachments.find((attachment) => isImage(attachment, image));
  return found && commentsOf(found);
}

export const isInMessage = (
  attachments: readonly UserComposerAttachment[],
  image: AttachmentMetadata,
): boolean => attachments.some((attachment) => isImage(attachment, image));

function withComments(
  attachment: UserComposerAttachment,
  comments: ImageComments | null,
): UserComposerAttachment {
  if (attachment.kind === "image") {
    const { comments: _before, ...metadata } = attachment.metadata;
    return { kind: "image", metadata: { ...metadata, ...(comments ? { comments } : {}) } };
  }
  if (attachment.kind !== "agent_attachment" || attachment.attachment.type !== "uploaded_file") {
    return attachment;
  }
  const { comments: _before, ...file } = attachment.attachment;
  return { ...attachment, attachment: { ...file, ...(comments ? { comments } : {}) } };
}

/** Puts the comments on the image in the message, and the image into it when it is not there. */
export function putComments(
  attachments: readonly UserComposerAttachment[],
  image: AttachmentMetadata,
  comments: ImageComments | null,
): UserComposerAttachment[] {
  if (!isInMessage(attachments, image)) {
    if (!comments) return [...attachments];
    return [...attachments, withComments({ kind: "image", metadata: image }, comments)];
  }
  return attachments.map((attachment) =>
    isImage(attachment, image) ? withComments(attachment, comments) : attachment,
  );
}

export const withoutImage = (
  attachments: readonly UserComposerAttachment[],
  image: AttachmentMetadata,
): UserComposerAttachment[] => attachments.filter((attachment) => !isImage(attachment, image));
