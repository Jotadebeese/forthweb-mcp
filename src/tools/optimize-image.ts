import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { resolveSafeInputPath, resolveSafeOutputPath } from "../lib/paths.js";

export const OptimizeImageInputSchema = z.object({
  inputPath: z
    .string()
    .min(1)
    .describe("Local path to the source image (PNG, JPEG, WebP, AVIF, TIFF, GIF)."),
  outputPath: z
    .string()
    .optional()
    .describe(
      "Optional output path. Defaults to a sibling file (e.g. hero.png -> hero.webp) without overwriting existing files.",
    ),
  format: z
    .enum(["webp", "avif", "jpeg", "png"])
    .default("webp")
    .describe("Target image format."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(82)
    .describe("Compression quality (1-100)."),
  maxWidth: z
    .number()
    .int()
    .min(16)
    .max(16384)
    .optional()
    .describe("Optional maximum width in pixels (preserves aspect ratio, never upscales)."),
  maxHeight: z
    .number()
    .int()
    .min(16)
    .max(16384)
    .optional()
    .describe("Optional maximum height in pixels (preserves aspect ratio, never upscales)."),
  effort: z
    .number()
    .int()
    .min(0)
    .max(9)
    .default(4)
    .describe("Encoder effort/compression level (WebP/AVIF 0-9)."),
  stripMetadata: z
    .boolean()
    .default(true)
    .describe("Strip EXIF/ICC/XMP metadata after applying EXIF orientation."),
  overwrite: z
    .boolean()
    .default(false)
    .describe("Set true to allow replacing an existing file or overwriting inputPath."),
});

export type OptimizeImageInput = z.infer<typeof OptimizeImageInputSchema>;

export interface OptimizeImageResult {
  inputPath: string;
  outputPath: string;
  format: OptimizeImageInput["format"];
  width: number;
  height: number;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
}

export async function runOptimizeImage(
  rawInput: Partial<OptimizeImageInput> & { inputPath: string },
  allowedRoots: string[],
): Promise<OptimizeImageResult> {
  const startedAt = performance.now();
  const input = OptimizeImageInputSchema.parse(rawInput);

  const inputRealPath = await resolveSafeInputPath(input.inputPath, allowedRoots);
  const safeOutputPath = await resolveSafeOutputPath({
    inputRealPath,
    outputPath: input.outputPath,
    newExtension: input.format === "jpeg" ? "jpg" : input.format,
    overwrite: input.overwrite,
    allowedRoots,
  });

  // Read into memory so overwrite: true can atomically replace inputPath on Windows without file locks.
  const sourceBuffer = await fs.readFile(inputRealPath);
  const beforeBytes = sourceBuffer.byteLength;

  await fs.mkdir(path.dirname(safeOutputPath), { recursive: true });

  // Apply EXIF rotation before stripping metadata so portraits keep upright orientation.
  let pipeline = sharp(sourceBuffer).rotate();

  if (input.maxWidth || input.maxHeight) {
    pipeline = pipeline.resize({
      width: input.maxWidth,
      height: input.maxHeight,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  if (!input.stripMetadata) {
    pipeline = pipeline.keepMetadata();
  }

  switch (input.format) {
    case "webp":
      pipeline = pipeline.webp({
        quality: input.quality,
        effort: Math.min(6, input.effort),
      });
      break;
    case "avif":
      pipeline = pipeline.avif({
        quality: input.quality,
        effort: Math.min(9, input.effort),
      });
      break;
    case "jpeg":
      pipeline = pipeline.jpeg({
        quality: input.quality,
        mozjpeg: true,
      });
      break;
    case "png":
      pipeline = pipeline.png({
        compressionLevel: Math.min(9, input.effort),
        palette: input.quality < 100,
        quality: input.quality,
      });
      break;
  }

  const tmpPath = `${safeOutputPath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    const info = await pipeline.toFile(tmpPath);
    await fs.rename(tmpPath, safeOutputPath);

    const afterBytes = info.size;
    const savedBytes = beforeBytes - afterBytes;
    const savedPercent =
      beforeBytes > 0 ? Number(((savedBytes / beforeBytes) * 100).toFixed(1)) : 0;

    return {
      inputPath: inputRealPath,
      outputPath: safeOutputPath,
      format: input.format,
      width: info.width,
      height: info.height,
      beforeBytes,
      afterBytes,
      savedBytes,
      savedPercent,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
