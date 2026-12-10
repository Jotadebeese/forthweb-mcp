import fs from "node:fs/promises";
import sharp from "sharp";
import { z } from "zod";
import { resolveSafeInputPath } from "../lib/paths.js";

export const PreviewImageInputSchema = z.object({
  path: z
    .string()
    .min(1)
    .describe("Local path to an image file to generate a compact preview thumbnail."),
  maxWidth: z
    .number()
    .int()
    .min(128)
    .max(1200)
    .default(720)
    .describe("Maximum thumbnail width/height in pixels (128-1200)."),
});

export type PreviewImageInput = z.infer<typeof PreviewImageInputSchema>;

export interface PreviewImageResult {
  path: string;
  dataUrl: string;
  mimeType: "image/png" | "image/webp";
  width: number;
  height: number;
  bytes: number;
}

export async function runPreviewImage(
  rawInput: Partial<PreviewImageInput> & { path: string },
  allowedRoots: string[],
): Promise<PreviewImageResult> {
  const input = PreviewImageInputSchema.parse(rawInput);
  const safePath = await resolveSafeInputPath(input.path, allowedRoots);

  // Read into memory so sharp/libvips never holds a Windows file descriptor lock on the path.
  const sourceBuffer = await fs.readFile(safePath);
  const meta = await sharp(sourceBuffer).metadata();
  const hasAlpha = Boolean(meta.hasAlpha);

  const pipeline = sharp(sourceBuffer)
    .rotate()
    .resize({
      width: input.maxWidth,
      height: input.maxWidth,
      fit: "inside",
      withoutEnlargement: true,
    });

  if (hasAlpha) {
    const { data, info } = await pipeline
      .png({ compressionLevel: 6 })
      .toBuffer({ resolveWithObject: true });

    return {
      path: safePath,
      dataUrl: `data:image/png;base64,${data.toString("base64")}`,
      mimeType: "image/png",
      width: info.width,
      height: info.height,
      bytes: data.byteLength,
    };
  }

  const { data, info } = await pipeline
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });

  return {
    path: safePath,
    dataUrl: `data:image/webp;base64,${data.toString("base64")}`,
    mimeType: "image/webp",
    width: info.width,
    height: info.height,
    bytes: data.byteLength,
  };
}
