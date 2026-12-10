import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type * as OrtTypes from "onnxruntime-node";
import sharp from "sharp";
import { z } from "zod";
import {
  BG_ENGINES,
  ensureModelFile,
  getModelCacheDir,
  type BgEngineId,
  type ModelEngineSpec,
} from "../lib/model-cache.js";
import { resolveSafeInputPath, resolveSafeOutputPath } from "../lib/paths.js";

export type NormalizationPreset = "isnet" | "unit" | "signed" | "imagenet";

export const NORMALIZATION_PRESETS: Record<
  NormalizationPreset,
  {
    rescale: boolean;
    mean: [number, number, number];
    std: [number, number, number];
  }
> = {
  isnet: {
    rescale: false,
    mean: [128, 128, 128],
    std: [256, 256, 256],
  },
  unit: {
    rescale: true,
    mean: [0, 0, 0],
    std: [1, 1, 1],
  },
  signed: {
    rescale: true,
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
  },
  imagenet: {
    rescale: true,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
  },
};

export const RemoveBackgroundInputSchema = z.object({
  inputPath: z
    .string()
    .min(1)
    .describe("Local path to source image (PNG, JPEG, WebP, AVIF, TIFF, GIF)."),
  outputPath: z
    .string()
    .optional()
    .describe(
      "Optional output path. Defaults to sibling '<stem>-cutout.<ext>' without overwriting existing files.",
    ),
  engine: z
    .enum(["general", "studio", "portrait"])
    .default("general")
    .describe(
      "Model preset: 'general' (IS-Net 1024px MIT, default), 'studio' (ORMBG 1024px soft edges), 'portrait' (MODNet 512px people/headshots).",
    ),
  modelPath: z
    .string()
    .optional()
    .describe(
      "Optional local path to a custom .onnx background-removal model (Bring Your Own Model). Must be a local .onnx file; skips HuggingFace download.",
    ),
  inputSize: z
    .number()
    .int()
    .min(128)
    .max(2048)
    .optional()
    .describe(
      "Optional square input resolution override (e.g. 1024 or 512) when using a custom modelPath.",
    ),
  normalization: z
    .enum(["isnet", "unit", "signed", "imagenet"])
    .optional()
    .describe(
      "Optional tensor normalization preset for custom models ('imagenet' for BiRefNet/RMBG-2.0/U2-Net, 'unit' for 0..1, 'signed' for -1..1, 'isnet' for IS-Net).",
    ),
  format: z
    .enum(["png", "webp"])
    .default("png")
    .describe("Output image format preserving alpha transparency."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(92)
    .describe("WebP encoding quality when format is 'webp' (1-100)."),
  edgeTrim: z
    .number()
    .int()
    .min(-6)
    .max(6)
    .default(0)
    .describe(
      "Morphological alpha edge trim in pixels: negative (-1..-6) erodes halos, positive (+1..+6) dilates mask.",
    ),
  feather: z
    .number()
    .int()
    .min(0)
    .max(10)
    .default(0)
    .describe("Box-blur alpha feather radius in pixels (0-10) for softer cutout edges."),
  background: z
    .string()
    .default("transparent")
    .describe(
      "Backdrop fill: 'transparent' (default) or a hex color such as '#ffffff' or '#eeeeee'.",
    ),
  overwrite: z
    .boolean()
    .default(false)
    .describe("Set true to allow replacing an existing file or overwriting inputPath."),
});

export type RemoveBackgroundInput = z.infer<typeof RemoveBackgroundInputSchema>;

export interface RemoveBackgroundResult {
  inputPath: string;
  outputPath: string;
  engine: BgEngineId;
  modelId: string;
  fromCache: boolean;
  format: RemoveBackgroundInput["format"];
  width: number;
  height: number;
  beforeBytes: number;
  afterBytes: number;
  durationMs: number;
}

export interface RemoveBackgroundRunOptions {
  modelDirOverride?: string;
  customModelPath?: string;
  onProgress?: (progress: {
    progress: number;
    total: number;
    message: string;
  }) => void;
}

const sessionCache = new Map<string, Promise<OrtTypes.InferenceSession>>();

async function getOrtSession(
  cacheKey: string,
  modelPath: string,
): Promise<OrtTypes.InferenceSession> {
  let pending = sessionCache.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const ort = await import("onnxruntime-node");
      return ort.InferenceSession.create(modelPath, {
        executionProviders: ["cpu"],
        logSeverityLevel: 3,
      });
    })();
    sessionCache.set(cacheKey, pending);
    pending.catch(() => {
      sessionCache.delete(cacheKey);
    });
  }
  return pending;
}

export function resolveEffectiveModelSpec(
  engineId: BgEngineId,
  overrides?: {
    inputSize?: number;
    normalization?: NormalizationPreset;
  },
): ModelEngineSpec {
  const base = BG_ENGINES[engineId];
  const norm = overrides?.normalization
    ? NORMALIZATION_PRESETS[overrides.normalization]
    : null;

  if (overrides?.inputSize !== undefined) {
    return {
      ...base,
      preprocess: {
        mode: "fixed",
        width: overrides.inputSize,
        height: overrides.inputSize,
        rescale: norm ? norm.rescale : base.preprocess.rescale,
        mean: norm ? norm.mean : base.preprocess.mean,
        std: norm ? norm.std : base.preprocess.std,
      },
    };
  }

  if (norm) {
    return {
      ...base,
      preprocess: {
        ...base.preprocess,
        rescale: norm.rescale,
        mean: norm.mean,
        std: norm.std,
      },
    };
  }

  return base;
}

function assertLocalOnnxModelInput(rawPath: string): void {
  const trimmed = rawPath.trim();
  if (/^https?:\/\//i.test(trimmed) || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    throw new Error(
      `Remote URLs are not allowed for modelPath ("${rawPath}"). Provide a local .onnx file path instead.`,
    );
  }
  if (!trimmed.toLowerCase().endsWith(".onnx")) {
    throw new Error(
      `Invalid modelPath "${rawPath}": custom models must be local .onnx files.`,
    );
  }
}

export function computeModelInputDimensions(
  origWidth: number,
  origHeight: number,
  spec: ModelEngineSpec,
): { width: number; height: number } {
  if (spec.preprocess.mode === "fixed") {
    return {
      width: spec.preprocess.width,
      height: spec.preprocess.height,
    };
  }

  const { shortestEdge, divisibility } = spec.preprocess;
  const minEdge = Math.max(1, Math.min(origWidth, origHeight));
  const scale = shortestEdge / minEdge;
  const scaledW = origWidth * scale;
  const scaledH = origHeight * scale;
  const align = (val: number) =>
    Math.max(divisibility, Math.round(val / divisibility) * divisibility);

  return {
    width: align(scaledW),
    height: align(scaledH),
  };
}

export function rgbBufferToNchwFloat32(
  rgb: Uint8Array,
  width: number,
  height: number,
  spec: ModelEngineSpec,
): Float32Array {
  const pixelCount = width * height;
  if (rgb.length < pixelCount * 3) {
    throw new Error(
      `RGB buffer too small: expected at least ${pixelCount * 3} bytes, got ${rgb.length}.`,
    );
  }

  const { rescale, mean, std } = spec.preprocess;
  const scale = rescale ? 1 / 255 : 1;
  const out = new Float32Array(pixelCount * 3);

  for (let i = 0; i < pixelCount; i++) {
    const p = i * 3;
    out[i] = (rgb[p] * scale - mean[0]) / std[0];
    out[pixelCount + i] = (rgb[p + 1] * scale - mean[1]) / std[1];
    out[pixelCount * 2 + i] = (rgb[p + 2] * scale - mean[2]) / std[2];
  }

  return out;
}

export function tensorOutputToAlphaUint8(
  data: Float32Array | ArrayLike<number>,
): Uint8Array {
  const len = data.length;
  const epsilon = 1e-5;
  let needsSigmoid = false;

  for (let i = 0; i < len; i++) {
    const v = Number(data[i]);
    if (v < -epsilon || v > 1 + epsilon) {
      needsSigmoid = true;
      break;
    }
  }

  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    let prob = Number(data[i]);
    if (needsSigmoid) {
      prob = 1 / (1 + Math.exp(-prob));
    }
    const clamped = prob < 0 ? 0 : prob > 1 ? 1 : prob;
    out[i] = Math.round(clamped * 255);
  }

  return out;
}

export function morphologicalEdgeTrim(
  alpha: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const r = Math.round(radius);
  if (r === 0) return alpha;

  const isErode = r < 0;
  const absR = Math.min(6, Math.abs(r));
  const temp = new Uint8Array(alpha.length);
  const out = new Uint8Array(alpha.length);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const xStart = Math.max(0, x - absR);
      const xEnd = Math.min(width - 1, x + absR);
      let extreme = isErode ? 255 : 0;
      for (let kx = xStart; kx <= xEnd; kx++) {
        const val = alpha[rowOffset + kx];
        if (isErode ? val < extreme : val > extreme) {
          extreme = val;
        }
      }
      temp[rowOffset + x] = extreme;
    }
  }

  for (let y = 0; y < height; y++) {
    const yStart = Math.max(0, y - absR);
    const yEnd = Math.min(height - 1, y + absR);
    for (let x = 0; x < width; x++) {
      let extreme = isErode ? 255 : 0;
      for (let ky = yStart; ky <= yEnd; ky++) {
        const val = temp[ky * width + x];
        if (isErode ? val < extreme : val > extreme) {
          extreme = val;
        }
      }
      out[y * width + x] = extreme;
    }
  }

  return out;
}

export function featherAlpha(
  alpha: Uint8Array,
  width: number,
  height: number,
  radius: number,
): Uint8Array {
  const r = Math.round(radius);
  if (r <= 0) return alpha;

  let src = new Uint8Array(alpha);
  let dst = new Uint8Array(alpha.length);

  for (let pass = 0; pass < 2; pass++) {
    const horiz = new Uint8Array(alpha.length);

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;
      let sum = 0;
      let count = 0;
      for (let kx = 0; kx <= Math.min(width - 1, r); kx++) {
        sum += src[rowOffset + kx];
        count++;
      }
      for (let x = 0; x < width; x++) {
        horiz[rowOffset + x] = Math.round(sum / count);
        const removeIdx = x - r;
        const addIdx = x + r + 1;
        if (removeIdx >= 0) {
          sum -= src[rowOffset + removeIdx];
          count--;
        }
        if (addIdx < width) {
          sum += src[rowOffset + addIdx];
          count++;
        }
      }
    }

    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let ky = 0; ky <= Math.min(height - 1, r); ky++) {
        sum += horiz[ky * width + x];
        count++;
      }
      for (let y = 0; y < height; y++) {
        dst[y * width + x] = Math.round(sum / count);
        const removeIdx = y - r;
        const addIdx = y + r + 1;
        if (removeIdx >= 0) {
          sum -= horiz[removeIdx * width + x];
          count--;
        }
        if (addIdx < height) {
          sum += horiz[addIdx * width + x];
          count++;
        }
      }
    }

    const swap = src;
    src = dst;
    dst = swap;
  }

  return src;
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned[0] + cleaned[0], 16),
      g: parseInt(cleaned[1] + cleaned[1], 16),
      b: parseInt(cleaned[2] + cleaned[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  throw new Error(
    `Invalid background color "${hex}". Use 'transparent' or a hex color like '#ffffff'.`,
  );
}

export function applyAlphaMaskToRgba(
  rgb: Uint8Array,
  alpha: Uint8Array,
  width: number,
  height: number,
  background: string,
): Uint8Array {
  const pixelCount = width * height;
  const rgba = new Uint8Array(pixelCount * 4);
  const trimmedBg = background.trim().toLowerCase();

  if (trimmedBg === "transparent") {
    for (let i = 0; i < pixelCount; i++) {
      const p3 = i * 3;
      const p4 = i * 4;
      rgba[p4] = rgb[p3];
      rgba[p4 + 1] = rgb[p3 + 1];
      rgba[p4 + 2] = rgb[p3 + 2];
      rgba[p4 + 3] = alpha[i];
    }
    return rgba;
  }

  const bg = parseHexColor(background);
  for (let i = 0; i < pixelCount; i++) {
    const a = alpha[i] / 255;
    const inv = 1 - a;
    const p3 = i * 3;
    const p4 = i * 4;
    rgba[p4] = Math.round(rgb[p3] * a + bg.r * inv);
    rgba[p4 + 1] = Math.round(rgb[p3 + 1] * a + bg.g * inv);
    rgba[p4 + 2] = Math.round(rgb[p3 + 2] * a + bg.b * inv);
    rgba[p4 + 3] = 255;
  }

  return rgba;
}

function resolveMaskOutputDims(
  dims: readonly number[],
  fallbackWidth: number,
  fallbackHeight: number,
): { width: number; height: number } {
  if (dims.length === 4) {
    return { height: dims[2], width: dims[3] };
  }
  if (dims.length === 3) {
    return { height: dims[1], width: dims[2] };
  }
  if (dims.length === 2) {
    return { height: dims[0], width: dims[1] };
  }
  return { width: fallbackWidth, height: fallbackHeight };
}

export async function upscaleAlphaMask(
  alpha: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): Promise<Uint8Array> {
  if (srcWidth === dstWidth && srcHeight === dstHeight) {
    return alpha;
  }

  // sharp expands 1-channel raw images to 3-channel sRGB during resize unless locked to b-w.
  const { data, info } = await sharp(alpha, {
    raw: { width: srcWidth, height: srcHeight, channels: 1 },
  })
    .toColorspace("b-w")
    .resize(dstWidth, dstHeight, { fit: "fill", kernel: "cubic" })
    .toColorspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 1 || data.length !== dstWidth * dstHeight) {
    throw new Error(
      `Expected 1-channel ${dstWidth}x${dstHeight} upscaled alpha mask, got ${info.channels}ch (${data.length} bytes).`,
    );
  }

  return new Uint8Array(data);
}

export async function runRemoveBackground(
  rawInput: Partial<RemoveBackgroundInput> & { inputPath: string },
  allowedRoots: string[],
  options: RemoveBackgroundRunOptions = {},
): Promise<RemoveBackgroundResult> {
  const startedAt = performance.now();
  const input = RemoveBackgroundInputSchema.parse(rawInput);

  if (input.background.trim().toLowerCase() !== "transparent") {
    parseHexColor(input.background);
  }

  const rawCustomModel =
    input.modelPath?.trim() || options.customModelPath?.trim() || undefined;
  if (rawCustomModel) {
    assertLocalOnnxModelInput(rawCustomModel);
  }

  const inputRealPath = await resolveSafeInputPath(input.inputPath, allowedRoots);
  const safeOutputPath = await resolveSafeOutputPath({
    inputRealPath,
    outputPath: input.outputPath,
    defaultSuffix: "-cutout",
    newExtension: input.format,
    overwrite: input.overwrite,
    allowedRoots,
  });

  // Read into memory so overwrite: true never collides with an open libvips handle on Windows.
  const sourceBuffer = await fs.readFile(inputRealPath);
  const beforeBytes = sourceBuffer.byteLength;

  const spec = resolveEffectiveModelSpec(input.engine, {
    inputSize: input.inputSize,
    normalization: input.normalization,
  });

  let resolvedModelPath: string;
  let resolvedModelId: string;
  let fromCache: boolean;
  let sessionCacheKey: string;

  if (rawCustomModel) {
    const modelAllowedRoots =
      allowedRoots.length > 0
        ? [...allowedRoots, getModelCacheDir(options.modelDirOverride)]
        : [];
    resolvedModelPath = await resolveSafeInputPath(rawCustomModel, modelAllowedRoots);
    resolvedModelId = path.basename(resolvedModelPath);
    fromCache = true;
    sessionCacheKey = `custom:${resolvedModelPath}`;
  } else {
    const modelFile = await ensureModelFile(input.engine, {
      cacheDirOverride: options.modelDirOverride,
      onProgress: options.onProgress
        ? ({ loaded, total }) => {
            options.onProgress?.({
              progress: loaded,
              total,
              message: `Downloading ${spec.label} (${spec.filename})...`,
            });
          }
        : undefined,
    });
    resolvedModelPath = modelFile.modelPath;
    resolvedModelId = spec.modelId;
    fromCache = modelFile.fromCache;
    sessionCacheKey = `${input.engine}:${resolvedModelPath}`;
  }

  const { data: origRgb, info: origInfo } = await sharp(sourceBuffer)
    .rotate()
    .removeAlpha()
    .toColorspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const origWidth = origInfo.width;
  const origHeight = origInfo.height;

  const modelDims = computeModelInputDimensions(origWidth, origHeight, spec);
  const resizedRgb = await sharp(origRgb, {
    raw: { width: origWidth, height: origHeight, channels: 3 },
  })
    .resize(modelDims.width, modelDims.height, { fit: "fill" })
    .raw()
    .toBuffer();

  const inputFloat = rgbBufferToNchwFloat32(
    resizedRgb,
    modelDims.width,
    modelDims.height,
    spec,
  );

  const ort = await import("onnxruntime-node");
  const session = await getOrtSession(sessionCacheKey, resolvedModelPath);
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];

  const tensor = new ort.Tensor("float32", inputFloat, [
    1,
    3,
    modelDims.height,
    modelDims.width,
  ]);
  const outputs = await session.run({ [inputName]: tensor });
  const maskTensor = outputs[outputName];
  if (!maskTensor) {
    throw new Error(
      `ONNX model "${resolvedModelId}" produced no output tensor "${outputName}".`,
    );
  }

  const maskDims = resolveMaskOutputDims(
    maskTensor.dims,
    modelDims.width,
    modelDims.height,
  );
  const maskPixels = maskDims.width * maskDims.height;
  const rawOutputData = maskTensor.data as Float32Array;
  const smallAlpha = tensorOutputToAlphaUint8(
    rawOutputData.subarray(0, maskPixels),
  );

  let finalAlpha = await upscaleAlphaMask(
    smallAlpha,
    maskDims.width,
    maskDims.height,
    origWidth,
    origHeight,
  );
  if (input.edgeTrim !== 0) {
    finalAlpha = morphologicalEdgeTrim(
      finalAlpha,
      origWidth,
      origHeight,
      input.edgeTrim,
    );
  }
  if (input.feather > 0) {
    finalAlpha = featherAlpha(finalAlpha, origWidth, origHeight, input.feather);
  }

  const rgba = applyAlphaMaskToRgba(
    origRgb,
    finalAlpha,
    origWidth,
    origHeight,
    input.background,
  );

  await fs.mkdir(path.dirname(safeOutputPath), { recursive: true });

  let encoder = sharp(rgba, {
    raw: { width: origWidth, height: origHeight, channels: 4 },
  });
  if (input.format === "webp") {
    encoder = encoder.webp({ quality: input.quality, alphaQuality: 100 });
  } else {
    encoder = encoder.png({ compressionLevel: 9 });
  }

  const tmpPath = `${safeOutputPath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    const outInfo = await encoder.toFile(tmpPath);
    await fs.rename(tmpPath, safeOutputPath);

    return {
      inputPath: inputRealPath,
      outputPath: safeOutputPath,
      engine: input.engine,
      modelId: resolvedModelId,
      fromCache,
      format: input.format,
      width: outInfo.width,
      height: outInfo.height,
      beforeBytes,
      afterBytes: outInfo.size,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
