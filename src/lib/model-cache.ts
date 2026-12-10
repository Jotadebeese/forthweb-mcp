import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type BgEngineId = "general" | "studio" | "portrait";

export type ModelPreprocessSpec =
  | {
      mode: "fixed";
      width: number;
      height: number;
      rescale: boolean;
      mean: [number, number, number];
      std: [number, number, number];
    }
  | {
      mode: "shortest-edge";
      shortestEdge: number;
      divisibility: number;
      rescale: boolean;
      mean: [number, number, number];
      std: [number, number, number];
    };

export interface ModelEngineSpec {
  id: BgEngineId;
  label: string;
  modelId: string;
  url: string;
  filename: string;
  sha256: string;
  bytes: number;
  license: "MIT" | "Apache-2.0";
  preprocess: ModelPreprocessSpec;
}

export const BG_ENGINES: Record<BgEngineId, ModelEngineSpec> = {
  general: {
    id: "general",
    label: "IS-Net General",
    modelId: "xrds/isnet-general-onnx-int8",
    url: "https://huggingface.co/xrds/isnet-general-onnx-int8/resolve/main/onnx/model_quantized.onnx",
    filename: "isnet-general-int8.onnx",
    sha256: "3b21a6706dc8d6e4ba9f5b31ebc6940f6c785b58862e27bb25daa9dd4424b87f",
    bytes: 44229662,
    license: "MIT",
    preprocess: {
      mode: "fixed",
      width: 1024,
      height: 1024,
      rescale: false,
      mean: [128, 128, 128],
      std: [256, 256, 256],
    },
  },
  studio: {
    id: "studio",
    label: "ORMBG Studio",
    modelId: "onnx-community/ormbg-ONNX",
    url: "https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx",
    filename: "ormbg-q8.onnx",
    sha256: "ffbcae62a7b675d616e64cb392ee028786c4cf74f83596590fba13733ef00171",
    bytes: 44315205,
    license: "Apache-2.0",
    preprocess: {
      mode: "fixed",
      width: 1024,
      height: 1024,
      rescale: true,
      mean: [0, 0, 0],
      std: [1, 1, 1],
    },
  },
  portrait: {
    id: "portrait",
    label: "MODNet Portrait",
    modelId: "Xenova/modnet",
    url: "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx",
    filename: "modnet.onnx",
    sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9",
    bytes: 25888640,
    license: "Apache-2.0",
    preprocess: {
      mode: "shortest-edge",
      shortestEdge: 512,
      divisibility: 32,
      rescale: true,
      mean: [0.5, 0.5, 0.5],
      std: [0.5, 0.5, 0.5],
    },
  },
};

export function getModelCacheDir(overrideDir?: string): string {
  if (overrideDir && overrideDir.trim().length > 0) {
    return path.resolve(overrideDir);
  }
  if (process.env.FORTHWEB_MODEL_DIR) {
    return path.resolve(process.env.FORTHWEB_MODEL_DIR);
  }
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, "forthweb", "models");
  }
  const xdgCache = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(xdgCache, "forthweb", "models");
}

export async function computeFileSha256(filePath: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  const handle = await fs.open(filePath, "r");
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

export interface EnsureModelFileOptions {
  cacheDirOverride?: string;
  urlOverride?: string;
  expectedSha256Override?: string;
  onProgress?: (progress: { loaded: number; total: number }) => void;
}

export async function ensureModelFile(
  engineId: BgEngineId,
  options: EnsureModelFileOptions = {},
): Promise<{ modelPath: string; fromCache: boolean; spec: ModelEngineSpec }> {
  const spec = BG_ENGINES[engineId];
  const cacheDir = getModelCacheDir(options.cacheDirOverride);
  const targetPath = path.join(cacheDir, spec.filename);
  const expectedSha256 = (
    options.expectedSha256Override ?? spec.sha256
  ).toLowerCase();
  const downloadUrl = options.urlOverride ?? spec.url;

  await fs.mkdir(cacheDir, { recursive: true });

  // Always verify cached digest so partial or corrupted weights never silently pass.
  try {
    const stat = await fs.stat(targetPath);
    if (stat.isFile()) {
      const actualSha = await computeFileSha256(targetPath);
      if (actualSha === expectedSha256) {
        return { modelPath: targetPath, fromCache: true, spec };
      }
      await fs.rm(targetPath, { force: true });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  const response = await fetch(downloadUrl, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(
      `Failed to download model "${spec.modelId}" from ${downloadUrl} (HTTP ${response.status}).`,
    );
  }

  const contentLength = Number(response.headers.get("content-length") || 0);
  const totalBytes = contentLength > 0 ? contentLength : spec.bytes;
  const tmpPath = `${targetPath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  const hash = crypto.createHash("sha256");
  const handle = await fs.open(tmpPath, "w");

  let loaded = 0;
  let lastProgressAt = 0;

  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        hash.update(value);
        await handle.write(value);
        loaded += value.byteLength;

        if (options.onProgress) {
          const now = Date.now();
          if (now - lastProgressAt >= 150) {
            lastProgressAt = now;
            options.onProgress({ loaded, total: totalBytes });
          }
        }
      }
    }

    await handle.close();

    if (options.onProgress) {
      options.onProgress({ loaded, total: loaded });
    }

    const digest = hash.digest("hex");
    if (digest !== expectedSha256) {
      await fs.rm(tmpPath, { force: true });
      throw new Error(
        `SHA-256 verification failed for ${spec.filename}: expected ${expectedSha256}, got ${digest}.`,
      );
    }

    await fs.rename(tmpPath, targetPath);
    return { modelPath: targetPath, fromCache: false, spec };
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function inspectModelCache(overrideDir?: string): Promise<{
  cacheDir: string;
  exists: boolean;
  cachedModels: { id: BgEngineId; filename: string; cached: boolean }[];
}> {
  const cacheDir = getModelCacheDir(overrideDir);
  let exists = false;
  try {
    const stat = await fs.stat(cacheDir);
    exists = stat.isDirectory();
  } catch {
    exists = false;
  }

  const cachedModels = await Promise.all(
    (Object.values(BG_ENGINES) as ModelEngineSpec[]).map(async (spec) => {
      try {
        await fs.access(path.join(cacheDir, spec.filename));
        return { id: spec.id, filename: spec.filename, cached: true };
      } catch {
        return { id: spec.id, filename: spec.filename, cached: false };
      }
    }),
  );

  return { cacheDir, exists, cachedModels };
}
