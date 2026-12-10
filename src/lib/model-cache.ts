import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type BgEngineId = "general" | "studio" | "portrait";

export interface ModelEngineSpec {
  id: BgEngineId;
  label: string;
  modelId: string;
  filename: string;
  inputSize: number;
  approxMb: number;
  license: "MIT" | "Apache-2.0";
}

export const BG_ENGINES: Record<BgEngineId, ModelEngineSpec> = {
  general: {
    id: "general",
    label: "IS-Net General",
    modelId: "xrds/isnet-general-onnx-int8",
    filename: "isnet-general-int8.onnx",
    inputSize: 1024,
    approxMb: 42,
    license: "MIT",
  },
  studio: {
    id: "studio",
    label: "ORMBG Studio",
    modelId: "onnx-community/ormbg-ONNX",
    filename: "ormbg-q8.onnx",
    inputSize: 1024,
    approxMb: 44,
    license: "Apache-2.0",
  },
  portrait: {
    id: "portrait",
    label: "MODNet Portrait",
    modelId: "Xenova/modnet",
    filename: "modnet.onnx",
    inputSize: 512,
    approxMb: 25,
    license: "Apache-2.0",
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
