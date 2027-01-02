import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import photonModule from "@silvia-odwyer/photon-node";
import { afterEach, describe, expect, it } from "vitest";
import type { UploadedFileAttachment } from "@getpaseo/protocol/messages";
import type { ImageComments } from "@getpaseo/protocol/ypaseo/image-comments";
import { resolveAgentPrompt } from "../../server/agent/prompt-attachments.js";
import { drawMarksOn } from "./draw-marks.js";
import { withComments } from "./index.js";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";

const { PhotonImage } = photonModule;
const GREY = 120;

function greyPng(width: number, height: number): Buffer {
  const pixels = new Uint8Array(width * height * 4).fill(GREY);
  for (let at = 3; at < pixels.length; at += 4) pixels[at] = 255;
  return Buffer.from(new PhotonImage(pixels, width, height).get_bytes());
}

function dotAt(base64: string, x: number, y: number): number[] {
  const image = PhotonImage.new_from_byteslice(Buffer.from(base64, "base64"));
  const at = (y * image.get_width() + x) * 4;
  return Array.from(image.get_raw_pixels().slice(at, at + 3));
}

const isRed = ([red = 0, green = 0, blue = 0]: number[]) => red > 180 && green < 90 && blue < 90;

const homes: string[] = [];
afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => removeTempDir(home)));
});

async function upload(
  home: string,
  name: string,
  comments?: ImageComments,
): Promise<UploadedFileAttachment> {
  const bytes = greyPng(400, 200);
  const folder = path.join(home, "uploads", `upload_${name}`);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "image.png"), bytes);
  return {
    type: "uploaded_file",
    role: "image",
    id: `upload_${name}`,
    fileName: "image.png",
    mimeType: "image/png",
    size: bytes.length,
    path: path.join(folder, "image.png"),
    ...(comments ? { comments } : {}),
  };
}

describe("comments on images", () => {
  it("puts each comment right after its image, and keeps it for the chat", async () => {
    const home = await createTempDir("image-comments-", { cleanup: "manual" });
    homes.push(home);
    const comments = {
      whole: "Too dark",
      marks: [{ x: 0.25, y: 0.5, text: "The hat is gone" }],
      source: "shots/sheet.png",
    };
    const resolved = await resolveAgentPrompt({
      paseoHome: home,
      text: "Please fix these",
      attachments: [await upload(home, "a"), await upload(home, "b", comments)],
    });
    const blocks = resolved.prompt as { type: string; text?: string; data?: string }[];
    expect(blocks.map(({ type }) => type)).toEqual(["text", "image", "image", "text"]);
    expect(blocks[3]).toMatchObject({
      mimeType: "text/plain",
      text: [
        "My comments on image 2 of 2 (shots/sheet.png):",
        "The whole image: Too dark",
        "Mark 1 (25% from the left, 50% from the top): The hat is gone",
        "The numbered rings were drawn for these comments. They are not part of the image.",
      ].join("\n"),
    });
    // The ring goes around the place and leaves it free.
    expect(isRed(dotAt(blocks[2]!.data!, 110, 100))).toBe(true);
    expect(dotAt(blocks[2]!.data!, 100, 100)).toEqual([GREY, GREY, GREY]);
    expect(dotAt(blocks[1]!.data!, 110, 100)).toEqual([GREY, GREY, GREY]);
    expect(resolved.uploadedImages.map((image) => image.comments)).toEqual([undefined, comments]);
  });

  it("names the places in words on an image it cannot draw on, and skips empty comments", async () => {
    const svg = { data: Buffer.from("<svg/>").toString("base64"), mimeType: "image/svg+xml" };
    const [drawn, empty] = await withComments([svg, svg], (index) =>
      index === 0
        ? { marks: [{ x: 7, y: Number.NaN, text: "here" }] }
        : { whole: "  ", marks: [{ x: 0, y: 0, text: "" }] },
    );
    expect(drawn).toEqual({
      ...svg,
      comments: "My comments on image 1 of 2:\nMark 1 (100% from the left, 0% from the top): here",
    });
    expect(empty).toBe(svg);
  });

  it("keeps the numbers inside the image, also at its edges", () => {
    const canvas = { pixels: new Uint8Array(200 * 100 * 4), width: 200, height: 100 };
    const corners = [0, 1, 2, 3].map((n) => ({ x: n % 2, y: n >> 1, text: "corner" }));
    drawMarksOn(canvas, corners);
    const painted = (x: number, y: number) => canvas.pixels[(y * 200 + x) * 4 + 3] === 255;
    expect([painted(15, 15), painted(15, 85), painted(185, 15), painted(185, 85)]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
