// YPaseo fork: see YPASEO.md (comments on images). What someone wrote about an image they send.
import { z } from "zod";

/** `x` and `y` are fractions of the image's width and height, as it is shown. */
export const ImageMarkSchema = z.object({ x: z.number(), y: z.number(), text: z.string() });
export type ImageMark = z.infer<typeof ImageMarkSchema>;

export const ImageCommentsSchema = z.object({
  /** About the whole image. */
  whole: z.string().optional(),
  /** About places in it. They are numbered from 1, in this order. */
  marks: z.array(ImageMarkSchema).optional(),
  /** The file or address the image was shown from, when it comes from the chat. */
  source: z.string().optional(),
});
export type ImageComments = z.infer<typeof ImageCommentsSchema>;

export const IMAGE_COMMENTS_TITLE = "Comments on an image";

/** A fraction within the image, whatever a client sent. */
export const fraction = (value: number): number =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/** Without what says nothing; null when nothing is left. */
export function writtenComments(comments: ImageComments | undefined): ImageComments | null {
  const whole = comments?.whole?.trim();
  const marks = (comments?.marks ?? [])
    .map((mark) => ({ x: mark.x, y: mark.y, text: mark.text.trim() }))
    .filter((mark) => mark.text);
  if (!whole && marks.length === 0) return null;
  return {
    ...(whole ? { whole } : {}),
    ...(marks.length > 0 ? { marks } : {}),
    ...(comments?.source ? { source: comments.source } : {}),
  };
}

const percent = (value: number) => `${Math.round(fraction(value) * 100)}%`;

/** What the model reads right after the image. */
export function imageCommentsText(
  comments: ImageComments,
  image: { number: number; count: number; marksDrawn: boolean },
): string {
  const { whole, marks = [], source } = comments;
  const which = image.count > 1 ? `image ${image.number} of ${image.count}` : "the image";
  const lines = [`My comments on ${which}${source ? ` (${source})` : ""}:`];
  if (whole) lines.push(marks.length > 0 ? `The whole image: ${whole}` : whole);
  marks.forEach(({ x, y, text }, index) => {
    lines.push(
      `Mark ${index + 1} (${percent(x)} from the left, ${percent(y)} from the top): ${text}`,
    );
  });
  if (marks.length > 0 && image.marksDrawn) {
    lines.push("The numbered rings were drawn for these comments. They are not part of the image.");
  }
  return lines.join("\n");
}
