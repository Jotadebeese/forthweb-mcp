#!/usr/bin/env node

import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../package.json" with { type: "json" };
import { logger } from "./lib/logger.js";
import { inspectModelCache } from "./lib/model-cache.js";
import { createForthwebServer } from "./server.js";

const execFileAsync = promisify(execFile);

interface ParsedCliArgs {
  command: "serve" | "doctor" | "help" | "version";
  roots: string[];
  modelDir?: string;
  customModelPath?: string;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const roots: string[] = [];
  let modelDir: string | undefined;
  let customModelPath = process.env.FORTHWEB_CUSTOM_MODEL?.trim() || undefined;
  let command: ParsedCliArgs["command"] = "serve";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--version" || arg === "-v") {
      command = "version";
      break;
    }
    if (arg === "--help" || arg === "-h") {
      command = "help";
      break;
    }
    if (arg === "doctor") {
      command = "doctor";
      continue;
    }
    if (arg === "--root" && argv[i + 1]) {
      roots.push(path.resolve(argv[i + 1]));
      i++;
      continue;
    }
    if (arg.startsWith("--root=")) {
      const value = arg.slice("--root=".length);
      if (value) roots.push(path.resolve(value));
      continue;
    }
    if (arg === "--model-dir" && argv[i + 1]) {
      modelDir = path.resolve(argv[i + 1]);
      i++;
      continue;
    }
    if (arg.startsWith("--model-dir=")) {
      const value = arg.slice("--model-dir=".length);
      if (value) modelDir = path.resolve(value);
      continue;
    }
    if (arg === "--custom-model" && argv[i + 1]) {
      customModelPath = path.resolve(argv[i + 1]);
      i++;
      continue;
    }
    if (arg.startsWith("--custom-model=")) {
      const value = arg.slice("--custom-model=".length);
      if (value) customModelPath = path.resolve(value);
      continue;
    }
  }

  return { command, roots, modelDir, customModelPath };
}

function printHelp(): void {
  const text = `forthweb-mcp v${pkg.version} — Local-first ForthWeb MCP server for image optimization, AI background removal & video compression

Usage:
  forthweb-mcp [options]      Start stdio MCP server (default)
  forthweb-mcp doctor         Inspect local engines, sharp, onnxruntime-node, model cache, and ffmpeg

Options:
  --root <dir>           Restrict file access to directory (repeatable)
  --model-dir <dir>      Override local ONNX model cache directory (env: FORTHWEB_MODEL_DIR)
  --custom-model <path>  Pin a local .onnx file for remove_background BYOM (env: FORTHWEB_CUSTOM_MODEL)
  -v, --version          Print package version
  -h, --help             Show this help

MCP Tools:
  optimize_image         Compress/resize to WebP, AVIF, JPEG, or PNG via sharp
  remove_background      Cut out backgrounds locally via ONNX (IS-Net, ORMBG, MODNet, or custom .onnx)
  compress_video         Compress, resize, and trim MP4/WebM locally via ffmpeg
  open_forthweb_studio   Open interactive ForthWeb Studio MCP App (inline / side pane / sidebar)

MCP Resources & Prompts:
  ui://forthweb/studio.html  Self-contained before/after compare & live tuner MCP App
  forthweb://guide           Usage guide & BYOM normalization presets
  optimize-assets            Guided asset optimization prompt
  cutout-image               Guided background removal prompt
  compress-video             Guided video compression prompt
`;
  process.stdout.write(text);
}

async function detectFfmpeg(): Promise<string | null> {
  const binary = process.env.FFMPEG_PATH || "ffmpeg";
  try {
    const { stdout } = await execFileAsync(binary, ["-version"], {
      timeout: 3000,
    });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim();
    return firstLine || binary;
  } catch {
    return null;
  }
}

async function runDoctor(
  modelDirOverride?: string,
  customModelPath?: string,
): Promise<void> {
  let sharpStatus = "unavailable";
  try {
    const sharpMod = await import("sharp");
    const versions = sharpMod.default.versions;
    sharpStatus = `ready (libvips ${versions.vips})`;
  } catch (error) {
    sharpStatus = `error (${error instanceof Error ? error.message : String(error)})`;
  }

  let ortStatus = "unavailable";
  try {
    await import("onnxruntime-node");
    ortStatus = "ready (CPU execution provider)";
  } catch (error) {
    ortStatus = `error (${error instanceof Error ? error.message : String(error)})`;
  }

  const cache = await inspectModelCache(modelDirOverride);
  const ffmpegLine = await detectFfmpeg();

  const report = [
    `forthweb-mcp v${pkg.version}`,
    `node: ${process.version} (${process.platform}/${process.arch})`,
    `sharp: ${sharpStatus}`,
    `onnxruntime-node: ${ortStatus}`,
    `modelCacheDir: ${cache.cacheDir} (${cache.exists ? "exists" : "not initialized yet"})`,
    ...cache.cachedModels.map(
      (m) => `  - ${m.id} (${m.filename}): ${m.cached ? "cached" : "not downloaded"}`,
    ),
    `customModel: ${customModelPath ?? "not set"}`,
    `ffmpeg: ${ffmpegLine ?? "not found in PATH (needed for compress_video)"}`,
  ].join("\n");

  process.stdout.write(`${report}\n`);
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.command === "version") {
    process.stdout.write(`${pkg.version}\n`);
    return;
  }

  if (parsed.command === "help") {
    printHelp();
    return;
  }

  if (parsed.command === "doctor") {
    await runDoctor(parsed.modelDir, parsed.customModelPath);
    return;
  }

  const server = createForthwebServer({
    version: pkg.version,
    allowedRoots: parsed.roots,
    modelDir: parsed.modelDir,
    customModelPath: parsed.customModelPath,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.info("ForthWeb MCP server connected over stdio", {
    version: pkg.version,
    allowedRoots: parsed.roots,
  });
}

main().catch((error) => {
  logger.error("Fatal error starting forthweb-mcp", {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
