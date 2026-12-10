import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { logger } from "./lib/logger.js";
import {
  CompressVideoInputSchema,
  runCompressVideo,
} from "./tools/compress-video.js";
import {
  OptimizeImageInputSchema,
  runOptimizeImage,
} from "./tools/optimize-image.js";
import {
  RemoveBackgroundInputSchema,
  runRemoveBackground,
} from "./tools/remove-background.js";

const OptimizeImageOutputSchema = z.object({
  inputPath: z.string(),
  outputPath: z.string(),
  format: z.enum(["webp", "avif", "jpeg", "png"]),
  width: z.number(),
  height: z.number(),
  beforeBytes: z.number(),
  afterBytes: z.number(),
  savedBytes: z.number(),
  savedPercent: z.number(),
  durationMs: z.number(),
});

const RemoveBackgroundOutputSchema = z.object({
  inputPath: z.string(),
  outputPath: z.string(),
  engine: z.enum(["general", "studio", "portrait"]),
  modelId: z.string(),
  fromCache: z.boolean(),
  format: z.enum(["png", "webp"]),
  width: z.number(),
  height: z.number(),
  beforeBytes: z.number(),
  afterBytes: z.number(),
  durationMs: z.number(),
});

const CompressVideoOutputSchema = z.object({
  inputPath: z.string(),
  outputPath: z.string(),
  format: z.enum(["mp4", "webm"]),
  mode: z.enum(["quality", "target-size", "bitrate"]),
  width: z.number(),
  height: z.number(),
  durationSec: z.number(),
  stripAudio: z.boolean(),
  beforeBytes: z.number(),
  afterBytes: z.number(),
  savedBytes: z.number(),
  savedPercent: z.number(),
  durationMs: z.number(),
});

export interface CreateServerOptions {
  version: string;
  allowedRoots: string[];
  modelDir?: string;
  customModelPath?: string;
}

const USAGE_GUIDE_MARKDOWN = `# ForthWeb MCP Usage Guide

100% local media optimization powered by \`sharp\`, \`onnxruntime-node\`, and local \`ffmpeg\`. Zero files leave your machine.

## Tools

### 1. \`optimize_image\`
Compress and resize local images (WebP, AVIF, JPEG, PNG).
- **Non-destructive default:** writes a sibling file (e.g. \`hero.png\` -> \`hero.webp\`). Pass \`overwrite: true\` only when intentionally replacing in place.
- **Useful options:** \`format\` (\`"webp"\` | \`"avif"\` | \`"jpeg"\` | \`"png"\`), \`quality\` (1-100, default 82), \`maxWidth\`, \`maxHeight\`, \`stripMetadata\` (default true after auto-EXIF orientation).

### 2. \`remove_background\`
Remove backgrounds locally via ONNX segmentation (\`<stem>-cutout.png\` by default).
- **Built-in engines:**
  - \`"general"\` (default): \`IS-Net\` quantized 1024px (MIT, ~42 MB cached on first run, SHA-256 verified)
  - \`"studio"\`: \`ORMBG\` quantized 1024px (Apache-2.0, soft edges)
  - \`"portrait"\`: \`MODNet\` 512px (Apache-2.0, fast portraits)
- **Bring Your Own Model (BYOM):** Pass a local \`.onnx\` path in \`modelPath\` (or launch with \`--custom-model\` / \`FORTHWEB_CUSTOM_MODEL\`) plus optional \`inputSize\` (128-2048) and \`normalization\`:
  - \`"imagenet"\`: BiRefNet / RMBG-2.0 / U2-Net
  - \`"unit"\`: 0..1 range
  - \`"signed"\`: -1..1 range
  - \`"isnet"\`: IS-Net [-0.5..0.5]
- **Edge & backdrop polish:** \`edgeTrim\` (-6..+6 px erode/dilate), \`feather\` (0..10 px blur), \`background\` (\`"transparent"\` or hex like \`"#ffffff"\`).

### 3. \`compress_video\`
Compress, resize, and trim local videos (\`<stem>-compressed.<ext>\` by default, requires \`ffmpeg\` on PATH or \`FFMPEG_PATH\`).
- **Modes:** \`"quality"\` (CRF, default), \`"target-size"\` (fit under \`targetSizeMb\`), \`"bitrate"\` (\`bitrateMbps\`).
- **Containers:** \`"mp4"\` (H.264 \`yuv420p\` + \`+faststart\` + AAC) or \`"webm"\` (VP9 + Opus).
- **Trim & scale:** \`startSec\`, \`endSec\`, \`maxDimension\`, \`fps\`, \`stripAudio\`.

## Safety Guarantees
- Start the server with \`--root <dir>\` (repeatable) to confine reads/writes to approved project directories.
- Custom \`.onnx\` models are local-only; remote URLs are rejected.
`;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function createForthwebServer(options: CreateServerOptions): McpServer {
  const server = new McpServer({
    name: "forthweb-mcp",
    version: options.version,
  });

  server.registerTool(
    "optimize_image",
    {
      title: "Optimize Image Locally",
      description:
        "Compress and resize a local image (WebP, AVIF, JPEG, PNG) using sharp with zero uploads. Writes a non-destructive sibling file by default.",
      inputSchema: OptimizeImageInputSchema,
      outputSchema: OptimizeImageOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = await runOptimizeImage(args, options.allowedRoots);
        const summary = [
          `Optimized to ${result.outputPath}`,
          `Format: ${result.format.toUpperCase()} (${result.width}x${result.height})`,
          `Size: ${formatBytes(result.beforeBytes)} -> ${formatBytes(result.afterBytes)} (${result.savedPercent}% saved) in ${result.durationMs}ms`,
        ].join("\n");

        return {
          content: [{ type: "text", text: summary }],
          structuredContent: { ...result },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error("optimize_image failed", { message });
        return {
          isError: true,
          content: [{ type: "text", text: `optimize_image error: ${message}` }],
        };
      }
    },
  );

  server.registerTool(
    "remove_background",
    {
      title: "Remove Image Background (Local AI)",
      description:
        "Remove image backgrounds 100% locally via cached ONNX models (IS-Net, ORMBG, MODNet) or a custom local .onnx modelPath (BYOM with normalization presets). Writes '<stem>-cutout.png' by default.",
      inputSchema: RemoveBackgroundInputSchema,
      outputSchema: RemoveBackgroundOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args, extra) => {
      try {
        const progressToken = extra._meta?.progressToken;
        const result = await runRemoveBackground(args, options.allowedRoots, {
          modelDirOverride: options.modelDir,
          customModelPath: options.customModelPath,
          onProgress:
            progressToken !== undefined
              ? ({ progress, total, message }) => {
                  void extra
                    .sendNotification({
                      method: "notifications/progress",
                      params: {
                        progressToken,
                        progress,
                        total,
                        message,
                      },
                    })
                    .catch(() => undefined);
                }
              : undefined,
        });

        const summary = [
          `Removed background to ${result.outputPath}`,
          `Engine: ${result.engine} (${result.modelId}, ${result.fromCache ? "local/cached" : "downloaded & SHA-256 verified"})`,
          `Output: ${result.format.toUpperCase()} (${result.width}x${result.height}), ${formatBytes(result.afterBytes)} in ${result.durationMs}ms`,
        ].join("\n");

        return {
          content: [{ type: "text", text: summary }],
          structuredContent: { ...result },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error("remove_background failed", { message });
        return {
          isError: true,
          content: [{ type: "text", text: `remove_background error: ${message}` }],
        };
      }
    },
  );

  server.registerTool(
    "compress_video",
    {
      title: "Compress & Trim Video Locally",
      description:
        "Compress, resize, and trim a local video (MP4 H.264 faststart or WebM VP9) using local ffmpeg with zero uploads. Supports quality CRF, target-size (fit under MB), bitrate, and trim presets.",
      inputSchema: CompressVideoInputSchema,
      outputSchema: CompressVideoOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args, extra) => {
      try {
        const progressToken = extra._meta?.progressToken;
        const result = await runCompressVideo(args, options.allowedRoots, {
          onProgress:
            progressToken !== undefined
              ? ({ progress, total, message }) => {
                  void extra
                    .sendNotification({
                      method: "notifications/progress",
                      params: {
                        progressToken,
                        progress,
                        total,
                        message,
                      },
                    })
                    .catch(() => undefined);
                }
              : undefined,
        });

        const summary = [
          `Compressed to ${result.outputPath}`,
          `Format: ${result.format.toUpperCase()} (${result.width}x${result.height}, ${result.durationSec}s, mode=${result.mode})`,
          `Size: ${formatBytes(result.beforeBytes)} -> ${formatBytes(result.afterBytes)} (${result.savedPercent}% saved) in ${result.durationMs}ms`,
        ].join("\n");

        return {
          content: [{ type: "text", text: summary }],
          structuredContent: { ...result },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error("compress_video failed", { message });
        return {
          isError: true,
          content: [{ type: "text", text: `compress_video error: ${message}` }],
        };
      }
    },
  );

  server.registerResource(
    "guide",
    "forthweb://guide",
    {
      title: "ForthWeb MCP Usage Guide",
      description:
        "Compact reference of local media tools, safe defaults, BYOM ONNX normalization presets, and workspace root rules.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: USAGE_GUIDE_MARKDOWN,
        },
      ],
    }),
  );

  server.registerPrompt(
    "optimize-assets",
    {
      title: "Optimize Web Image Assets",
      description:
        "Optimize one image or an asset directory using forthweb optimize_image without overwriting originals.",
      argsSchema: {
        targetPath: z
          .string()
          .describe("Image file or directory path to optimize (e.g. ./public/images)."),
        format: z
          .string()
          .optional()
          .describe("Target format: webp (default), avif, jpeg, or png."),
        maxWidth: z
          .string()
          .optional()
          .describe("Optional maximum pixel width (e.g. 1600)."),
      },
    },
    ({ targetPath, format, maxWidth }) => {
      const targetFmt = format?.trim() || "webp";
      const widthClause = maxWidth?.trim()
        ? ` and maxWidth ${maxWidth.trim()}px`
        : "";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Inspect "${targetPath}" and optimize all image files locally using the forthweb \`optimize_image\` tool targeting format "${targetFmt}"${widthClause}. Keep originals intact (do not pass overwrite: true) unless strictly requested, and summarize total before/after byte savings.`,
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "cutout-image",
    {
      title: "Cut Out Image Background",
      description:
        "Remove an image background locally with forthweb remove_background and inspect edge quality.",
      argsSchema: {
        inputPath: z.string().describe("Local image file path."),
        engine: z
          .string()
          .optional()
          .describe("Preset: general (default), studio, or portrait."),
        background: z
          .string()
          .optional()
          .describe("Backdrop: transparent (default) or hex like #ffffff."),
      },
    },
    ({ inputPath, engine, background }) => {
      const selectedEngine = engine?.trim() || "general";
      const selectedBg = background?.trim() || "transparent";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Remove the background from "${inputPath}" locally using the forthweb \`remove_background\` tool with engine "${selectedEngine}" and background "${selectedBg}". Report the output file path and size, and suggest an \`edgeTrim\` (-1..-2) pass if halos remain.`,
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "compress-video",
    {
      title: "Compress & Trim Local Video",
      description:
        "Compress or resize a local video for web delivery using forthweb compress_video without uploading.",
      argsSchema: {
        inputPath: z.string().describe("Local video file path."),
        targetSizeMb: z
          .string()
          .optional()
          .describe("Optional target size ceiling in MB (e.g. 5)."),
        maxDimension: z
          .string()
          .optional()
          .describe("Optional max pixel dimension (e.g. 1280 or 1080)."),
        format: z
          .string()
          .optional()
          .describe("Target format: mp4 (default) or webm."),
      },
    },
    ({ inputPath, targetSizeMb, maxDimension, format }) => {
      const fmt = format?.trim() || "mp4";
      const sizeClause = targetSizeMb?.trim()
        ? ` using mode "target-size" with targetSizeMb=${targetSizeMb.trim()}`
        : ` using mode "quality"`;
      const dimClause = maxDimension?.trim()
        ? ` and maxDimension=${maxDimension.trim()}`
        : "";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Compress "${inputPath}" locally to "${fmt}"${sizeClause}${dimClause} via the forthweb \`compress_video\` tool without overwriting the original, and summarize the resulting dimensions, duration, and byte savings.`,
            },
          },
        ],
      };
    },
  );

  return server;
}
