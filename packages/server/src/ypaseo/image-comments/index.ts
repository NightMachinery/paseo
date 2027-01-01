// YPaseo fork: see YPASEO.md (comments on images).
import {
  IMAGE_COMMENTS_TITLE,
  imageCommentsText,
  writtenComments,
  type ImageComments,
} from "@getpaseo/protocol/ypaseo/image-comments";
import type { AgentAttachment } from "@getpaseo/protocol/messages";
import type { AgentPromptContentBlock } from "../../server/agent/agent-sdk-types.js";
import type { ImageAttachment } from "../../server/agent/preprocess-image.js";
import { withMarks } from "./draw-marks.js";

/** An image for the model; `comments` is what it reads right after the image. */
export interface CommentedImage extends ImageAttachment {
  comments?: string;
}

/** Draws the marks of each image's comments and puts the comments into words. */
export async function withComments(
  images: readonly ImageAttachment[],
  commentsOf: (index: number) => ImageComments | undefined,
): Promise<CommentedImage[]> {
  const commented: CommentedImage[] = [];
  for (const [index, image] of images.entries()) {
    const comments = writtenComments(commentsOf(index));
    if (!comments) {
      commented.push(image);
      continue;
    }
    const drawn = comments.marks ? await withMarks(image, comments.marks) : null;
    commented.push({
      ...(drawn ?? image),
      comments: imageCommentsText(comments, {
        number: index + 1,
        count: images.length,
        marksDrawn: drawn !== null,
      }),
    });
  }
  return commented;
}

/** Its MIME type tells it from what the person typed, as with every attachment sent as text. */
export const commentsBlock = (text: string): Extract<AgentAttachment, { type: "text" }> => ({
  type: "text",
  mimeType: "text/plain",
  title: IMAGE_COMMENTS_TITLE,
  text,
});

export const isCommentsBlock = (block: AgentPromptContentBlock): boolean =>
  block.type === "text" && "title" in block && block.title === IMAGE_COMMENTS_TITLE;
