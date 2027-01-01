// YPaseo fork: see YPASEO.md (comments on images). Draws numbered rings into a copy of an image, so
// that the model sees which place a comment is about.
import type { PhotonImage } from "@silvia-odwyer/photon-node";
import { fraction, type ImageMark } from "@getpaseo/protocol/ypaseo/image-comments";
import { applyExifOrientation } from "../../server/agent/exif-orientation.js";
import { isAnimatedContainer, sniffRasterMimeType } from "../../server/agent/image-dimensions.js";
import {
  encodeWithinBudget,
  loadPhoton,
  MAX_IMAGE_BYTES,
  type ImageAttachment,
} from "../../server/agent/preprocess-image.js";

type Rgb = readonly [number, number, number];
const RED: Rgb = [224, 32, 44];
const WHITE: Rgb = [255, 255, 255];
const CAN_DRAW_ON = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Digits 0 to 9, five dots wide and seven high, a row per number. */
const DIGITS: readonly (readonly number[])[] = [
  [14, 17, 19, 21, 25, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 2, 4, 8, 31],
  [31, 2, 4, 2, 1, 17, 14],
  [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 30, 1, 1, 17, 14],
  [6, 8, 16, 30, 17, 17, 14],
  [31, 1, 2, 4, 8, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 2, 12],
];

export interface Canvas {
  /** Four bytes per dot: red, green, blue, opacity. */
  pixels: Uint8Array;
  width: number;
  height: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Paints `color` inside the box; `cover` says how much of the dot around a point it covers. */
function paint(
  { pixels, width, height }: Canvas,
  box: Box,
  color: Rgb,
  cover: (x: number, y: number) => number,
): void {
  const fromX = Math.max(0, Math.floor(box.left));
  const toX = Math.min(width - 1, Math.ceil(box.right));
  const toY = Math.min(height - 1, Math.ceil(box.bottom));
  for (let y = Math.max(0, Math.floor(box.top)); y <= toY; y += 1) {
    for (let x = fromX; x <= toX; x += 1) {
      const share = Math.min(1, Math.max(0, cover(x + 0.5, y + 0.5)));
      if (share === 0) continue;
      const at = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[at + channel] = Math.round(
          pixels[at + channel]! * (1 - share) + color[channel]! * share,
        );
      }
      pixels[at + 3] = Math.round(pixels[at + 3]! * (1 - share) + 255 * share);
    }
  }
}

function paintDisc(canvas: Canvas, x: number, y: number, radius: number, color: Rgb): void {
  const box = { left: x - radius, top: y - radius, right: x + radius, bottom: y + radius };
  paint(canvas, box, color, (dotX, dotY) => radius + 0.5 - Math.hypot(dotX - x, dotY - y));
}

function paintRing(
  canvas: Canvas,
  { x, y, radius, stroke }: { x: number; y: number; radius: number; stroke: number },
  color: Rgb,
): void {
  const outer = radius + stroke;
  const box = { left: x - outer, top: y - outer, right: x + outer, bottom: y + outer };
  paint(
    canvas,
    box,
    color,
    (dotX, dotY) => stroke / 2 + 0.5 - Math.abs(Math.hypot(dotX - x, dotY - y) - radius),
  );
}

function paintNumber(canvas: Canvas, x: number, y: number, size: number, value: number): void {
  const digits = Array.from(String(value), Number);
  const columns = digits.length * 6 - 1;
  // As large as fits into the disc.
  const dot = (size * 1.5) / Math.hypot(columns, 7);
  const left = x - (columns * dot) / 2;
  const top = y - (7 * dot) / 2;
  const box = { left, top, right: left + columns * dot, bottom: top + 7 * dot };
  paint(canvas, box, WHITE, (dotX, dotY) => {
    const column = Math.floor((dotX - left) / dot);
    const row = Math.floor((dotY - top) / dot);
    const glyph = DIGITS[digits[Math.floor(column / 6)] ?? -1];
    const place = column % 6;
    if (!glyph || column < 0 || place > 4) return 0;
    return ((glyph[row] ?? 0) >> (4 - place)) & 1;
  });
}

export function drawMarksOn(canvas: Canvas, marks: readonly ImageMark[]): void {
  const shorter = Math.min(canvas.width, canvas.height);
  const radius = Math.min(28, Math.max(Math.min(10, shorter * 0.1), shorter * 0.02));
  const stroke = Math.max(2, radius * 0.25);
  const placed = marks.map((mark) => ({
    x: fraction(mark.x) * canvas.width,
    y: fraction(mark.y) * canvas.height,
  }));
  for (const { x, y } of placed) {
    paintRing(canvas, { x, y, radius, stroke: stroke * 2 }, WHITE);
    paintRing(canvas, { x, y, radius, stroke }, RED);
  }
  placed.forEach(({ x, y }, index) => {
    // The number stands beside its ring, on the side that has room for it.
    const away = radius * 1.5;
    const badgeX = x + away + radius > canvas.width ? x - away : x + away;
    const badgeY = y - away - radius < 0 ? y + away : y - away;
    paintDisc(canvas, badgeX, badgeY, radius + stroke / 2, WHITE);
    paintDisc(canvas, badgeX, badgeY, radius, RED);
    paintNumber(canvas, badgeX, badgeY, radius, index + 1);
  });
}

/** The image with its marks, or null when this host cannot draw on it. */
export async function withMarks(
  image: ImageAttachment,
  marks: readonly ImageMark[],
): Promise<ImageAttachment | null> {
  const input = Buffer.from(image.data, "base64");
  const type = sniffRasterMimeType(input);
  if (!type || !CAN_DRAW_ON.has(type) || isAnimatedContainer(input)) return null;
  const photon = await loadPhoton();
  const images: PhotonImage[] = [];
  const keep = (next: PhotonImage) => {
    if (!images.includes(next)) images.push(next);
    return next;
  };
  try {
    const stored = keep(photon.PhotonImage.new_from_byteslice(input));
    const shown = keep(applyExifOrientation({ photon, image: stored, originalBytes: input }));
    const canvas = {
      pixels: shown.get_raw_pixels(),
      width: shown.get_width(),
      height: shown.get_height(),
    };
    drawMarksOn(canvas, marks);
    const drawn = keep(new photon.PhotonImage(canvas.pixels, canvas.width, canvas.height));
    const result = encodeWithinBudget(drawn, MAX_IMAGE_BYTES);
    const { bytes, mimeType } = result.fits ? result.encoded : result.smallest;
    return { data: Buffer.from(bytes).toString("base64"), mimeType };
  } catch {
    // The image itself still goes out; its comments then name the places in words alone.
    return null;
  } finally {
    for (const used of images) used.free();
  }
}
