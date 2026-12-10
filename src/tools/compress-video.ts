import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { resolveSafeInputPath, resolveSafeOutputPath } from "../lib/paths.js";

const execFileAsync = promisify(execFile);

export const CompressVideoInputSchema = z.object({
  inputPath: z
    .string()
    .min(1)
    .describe("Local path to source video (MP4, MOV, WebM, MKV, AVI, etc.)."),
  outputPath: z
    .string()
    .optional()
    .describe(
      "Optional output path. Defaults to sibling '<stem>-compressed.<ext>' without overwriting existing files.",
    ),
  format: z
    .enum(["mp4", "webm"])
    .default("mp4")
    .describe("Target container/codec: 'mp4' (H.264 + AAC, faststart) or 'webm' (VP9 + Opus)."),
  mode: z
    .enum(["quality", "target-size", "bitrate"])
    .default("quality")
    .describe(
      "Compression mode: 'quality' (CRF, default), 'target-size' (fit under targetSizeMb), or 'bitrate' (explicit bitrateMbps).",
    ),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(75)
    .describe("Visual quality (1-100, default 75 -> CRF 23 for MP4 / CRF 26 for WebM) in 'quality' mode."),
  targetSizeMb: z
    .number()
    .positive()
    .max(2000)
    .optional()
    .describe("Target output file size in MB when mode is 'target-size'."),
  bitrateMbps: z
    .number()
    .positive()
    .max(100)
    .optional()
    .describe("Explicit target video bitrate in Mbps when mode is 'bitrate'."),
  maxDimension: z
    .number()
    .int()
    .min(160)
    .max(3840)
    .optional()
    .describe("Optional maximum width or height in pixels (preserves aspect ratio, never upscales)."),
  fps: z
    .number()
    .int()
    .min(1)
    .max(60)
    .optional()
    .describe("Optional frame rate limit (1-60 fps)."),
  startSec: z
    .number()
    .min(0)
    .optional()
    .describe("Optional trim start timestamp in seconds."),
  endSec: z
    .number()
    .positive()
    .optional()
    .describe("Optional trim end timestamp in seconds (must exceed startSec)."),
  stripAudio: z
    .boolean()
    .default(false)
    .describe("Remove all audio tracks when true."),
  overwrite: z
    .boolean()
    .default(false)
    .describe("Set true to allow replacing an existing file or overwriting inputPath."),
});

export type CompressVideoInput = z.infer<typeof CompressVideoInputSchema>;

export interface CompressVideoResult {
  inputPath: string;
  outputPath: string;
  format: CompressVideoInput["format"];
  mode: CompressVideoInput["mode"];
  width: number;
  height: number;
  durationSec: number;
  stripAudio: boolean;
  beforeBytes: number;
  afterBytes: number;
  savedBytes: number;
  savedPercent: number;
  durationMs: number;
}

export interface CompressVideoRunOptions {
  onProgress?: (progress: {
    progress: number;
    total: number;
    message: string;
  }) => void;
}

export interface VideoProbeInfo {
  width: number;
  height: number;
  durationSec: number;
  hasAudio: boolean;
}

export function qualityToCrf(quality: number, format: "mp4" | "webm"): number {
  const clamped = Math.max(1, Math.min(100, quality));
  if (format === "mp4") {
    return Math.round(36 - ((clamped - 1) / 99) * 18);
  }
  return Math.round(44 - ((clamped - 1) / 99) * 24);
}

export function computeTargetVideoBitrateKbps(params: {
  targetSizeMb: number;
  durationSec: number;
  hasAudio: boolean;
  audioBitrateKbps?: number;
}): number {
  const { targetSizeMb, durationSec, hasAudio, audioBitrateKbps = 96 } = params;
  const safeDuration = Math.max(0.25, durationSec);
  const usableBits = targetSizeMb * 8 * 1024 * 1024 * 0.94;
  const totalKbps = usableBits / safeDuration / 1000;
  const videoKbps = totalKbps - (hasAudio ? audioBitrateKbps : 0);
  return Math.max(150, Math.round(videoKbps));
}

export function buildScaleFilter(maxDimension?: number): string {
  if (maxDimension !== undefined) {
    return `scale='min(${maxDimension},iw)':'min(${maxDimension},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  }
  return "scale=trunc(iw/2)*2:trunc(ih/2)*2";
}

export function buildFfmpegArgs(params: {
  inputPath: string;
  tmpOutputPath: string;
  format: "mp4" | "webm";
  mode: "quality" | "target-size" | "bitrate";
  quality: number;
  videoBitrateKbps?: number;
  maxDimension?: number;
  fps?: number;
  startSec?: number;
  endSec?: number;
  stripAudio: boolean;
}): string[] {
  const {
    inputPath,
    tmpOutputPath,
    format,
    mode,
    quality,
    videoBitrateKbps,
    maxDimension,
    fps,
    startSec,
    endSec,
    stripAudio,
  } = params;

  const args: string[] = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-y",
    "-progress",
    "pipe:1",
  ];

  if (startSec !== undefined) {
    args.push("-ss", String(startSec));
  }

  args.push("-i", inputPath);

  if (endSec !== undefined) {
    const startOffset = startSec ?? 0;
    const trimDuration = endSec - startOffset;
    if (trimDuration <= 0) {
      throw new Error("endSec must be greater than startSec.");
    }
    args.push("-t", trimDuration.toFixed(3));
  }

  args.push("-vf", buildScaleFilter(maxDimension));

  if (fps !== undefined) {
    args.push("-r", String(fps));
  }

  args.push("-pix_fmt", "yuv420p");

  if (format === "mp4") {
    args.push("-c:v", "libx264", "-preset", "medium", "-movflags", "+faststart");
    if (mode === "quality") {
      args.push("-crf", String(qualityToCrf(quality, "mp4")));
    } else {
      const kbps = Math.max(150, Math.round(videoBitrateKbps ?? 1000));
      args.push(
        "-b:v",
        `${kbps}k`,
        "-maxrate",
        `${Math.round(kbps * 1.5)}k`,
        "-bufsize",
        `${kbps * 2}k`,
      );
    }

    if (stripAudio) {
      args.push("-an");
    } else {
      args.push("-c:a", "aac", "-b:a", "128k");
    }
  } else {
    args.push("-c:v", "libvpx-vp9", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2");
    if (mode === "quality") {
      args.push("-crf", String(qualityToCrf(quality, "webm")), "-b:v", "0");
    } else {
      const kbps = Math.max(150, Math.round(videoBitrateKbps ?? 1000));
      args.push("-b:v", `${kbps}k`);
    }

    if (stripAudio) {
      args.push("-an");
    } else {
      args.push("-c:a", "libopus", "-b:a", "96k");
    }
  }

  args.push("-f", format, tmpOutputPath);
  return args;
}

export async function resolveFfmpegBinary(): Promise<string> {
  const binary = process.env.FFMPEG_PATH?.trim() || "ffmpeg";
  try {
    await execFileAsync(binary, ["-version"], { timeout: 5000 });
    return binary;
  } catch {
    throw new Error(
      `Local ffmpeg binary not found (tried "${binary}"). Install ffmpeg (e.g. 'brew install ffmpeg', 'winget install Gyan.FFmpeg', or 'apt install ffmpeg') or set FFMPEG_PATH.`,
    );
  }
}

export function resolveFfprobeBinary(ffmpegBin: string): string {
  if (process.env.FFPROBE_PATH?.trim()) {
    return process.env.FFPROBE_PATH.trim();
  }
  if (ffmpegBin.includes("/") || ffmpegBin.includes("\\")) {
    const parsed = path.parse(ffmpegBin);
    const probeName = parsed.name.replace(/ffmpeg/i, "ffprobe") + parsed.ext;
    return path.join(parsed.dir, probeName);
  }
  return "ffprobe";
}

export async function probeVideo(
  filePath: string,
  ffprobeBin: string,
): Promise<VideoProbeInfo | null> {
  try {
    const { stdout } = await execFileAsync(
      ffprobeBin,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,width,height",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 10000 },
    );

    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    };

    const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
    const hasAudio = Boolean(parsed.streams?.some((s) => s.codec_type === "audio"));
    const durationSec = Number(parsed.format?.duration || 0);

    return {
      width: videoStream?.width ?? 0,
      height: videoStream?.height ?? 0,
      durationSec: Number.isFinite(durationSec) ? durationSec : 0,
      hasAudio,
    };
  } catch {
    return null;
  }
}

function runFfmpegWithProgress(params: {
  ffmpegBin: string;
  args: string[];
  expectedDurationSec: number;
  onProgress?: CompressVideoRunOptions["onProgress"];
}): Promise<void> {
  const { ffmpegBin, args, expectedDurationSec, onProgress } = params;

  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderrText = "";
    let stdoutBuffer = "";
    let lastEmitAt = 0;

    child.stderr.on("data", (chunk: Buffer) => {
      if (stderrText.length < 8192) {
        stderrText += chunk.toString("utf8");
      }
    });

    child.stdout.on("data", (chunk: Buffer) => {
      if (!onProgress) return;
      stdoutBuffer += chunk.toString("utf8");
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.startsWith("out_time_us=")) continue;
        const micros = Number(line.slice("out_time_us=".length));
        if (!Number.isFinite(micros) || micros < 0) continue;

        const now = Date.now();
        if (now - lastEmitAt < 200) continue;
        lastEmitAt = now;

        const outSec = micros / 1_000_000;
        const total = Math.max(0.1, expectedDurationSec);
        const clamped = Math.min(total, outSec);
        onProgress({
          progress: Number(clamped.toFixed(2)),
          total: Number(total.toFixed(2)),
          message: `Encoding video (${clamped.toFixed(1)}s / ${total.toFixed(1)}s)...`,
        });
      }
    });

    child.on("error", (err) => {
      reject(err);
    });

    child.on("close", (code) => {
      if (code === 0) {
        if (onProgress) {
          const total = Math.max(0.1, expectedDurationSec);
          onProgress({
            progress: Number(total.toFixed(2)),
            total: Number(total.toFixed(2)),
            message: "Encoding complete.",
          });
        }
        resolve();
      } else {
        reject(
          new Error(
            `ffmpeg exited with code ${code}: ${stderrText.trim() || "unknown encoding error"}`,
          ),
        );
      }
    });
  });
}

export async function runCompressVideo(
  rawInput: Partial<CompressVideoInput> & { inputPath: string },
  allowedRoots: string[],
  options: CompressVideoRunOptions = {},
): Promise<CompressVideoResult> {
  const startedAt = performance.now();
  const input = CompressVideoInputSchema.parse(rawInput);

  if (input.mode === "target-size" && input.targetSizeMb === undefined) {
    throw new Error("targetSizeMb is required when mode is 'target-size'.");
  }
  if (input.mode === "bitrate" && input.bitrateMbps === undefined) {
    throw new Error("bitrateMbps is required when mode is 'bitrate'.");
  }
  if (input.endSec !== undefined && input.endSec <= (input.startSec ?? 0)) {
    throw new Error("endSec must be greater than startSec.");
  }

  const inputRealPath = await resolveSafeInputPath(input.inputPath, allowedRoots);
  const safeOutputPath = await resolveSafeOutputPath({
    inputRealPath,
    outputPath: input.outputPath,
    defaultSuffix: "-compressed",
    newExtension: input.format,
    overwrite: input.overwrite,
    allowedRoots,
  });

  const ffmpegBin = await resolveFfmpegBinary();
  const ffprobeBin = resolveFfprobeBinary(ffmpegBin);
  const sourceProbe = await probeVideo(inputRealPath, ffprobeBin);
  const inputStat = await fs.stat(inputRealPath);
  const beforeBytes = inputStat.size;

  const sourceDuration = sourceProbe?.durationSec ?? 0;
  const effectiveDuration =
    input.endSec !== undefined
      ? input.endSec - (input.startSec ?? 0)
      : input.startSec !== undefined && sourceDuration > input.startSec
        ? sourceDuration - input.startSec
        : sourceDuration;

  let videoBitrateKbps: number | undefined;
  if (input.mode === "target-size") {
    if (effectiveDuration <= 0) {
      throw new Error(
        "Unable to determine video duration via ffprobe for target-size mode.",
      );
    }
    videoBitrateKbps = computeTargetVideoBitrateKbps({
      targetSizeMb: input.targetSizeMb!,
      durationSec: effectiveDuration,
      hasAudio: Boolean(sourceProbe?.hasAudio) && !input.stripAudio,
      audioBitrateKbps: input.format === "mp4" ? 128 : 96,
    });
  } else if (input.mode === "bitrate") {
    videoBitrateKbps = Math.round(input.bitrateMbps! * 1000);
  }

  await fs.mkdir(path.dirname(safeOutputPath), { recursive: true });
  const tmpPath = `${safeOutputPath}.${crypto.randomBytes(6).toString("hex")}.tmp.${input.format}`;

  const args = buildFfmpegArgs({
    inputPath: inputRealPath,
    tmpOutputPath: tmpPath,
    format: input.format,
    mode: input.mode,
    quality: input.quality,
    videoBitrateKbps,
    maxDimension: input.maxDimension,
    fps: input.fps,
    startSec: input.startSec,
    endSec: input.endSec,
    stripAudio: input.stripAudio,
  });

  try {
    await runFfmpegWithProgress({
      ffmpegBin,
      args,
      expectedDurationSec: effectiveDuration > 0 ? effectiveDuration : 1,
      onProgress: options.onProgress,
    });

    await fs.rename(tmpPath, safeOutputPath);

    const outStat = await fs.stat(safeOutputPath);
    const outProbe = await probeVideo(safeOutputPath, ffprobeBin);
    const afterBytes = outStat.size;
    const savedBytes = beforeBytes - afterBytes;
    const savedPercent =
      beforeBytes > 0 ? Number(((savedBytes / beforeBytes) * 100).toFixed(1)) : 0;

    return {
      inputPath: inputRealPath,
      outputPath: safeOutputPath,
      format: input.format,
      mode: input.mode,
      width: outProbe?.width || sourceProbe?.width || 0,
      height: outProbe?.height || sourceProbe?.height || 0,
      durationSec: Number(
        (outProbe?.durationSec || effectiveDuration || 0).toFixed(2),
      ),
      stripAudio: input.stripAudio,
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
