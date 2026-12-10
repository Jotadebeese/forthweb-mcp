import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { logger } from "./lib/logger.js";
import {
  GenerateSecretInputSchema,
  runGenerateSecret,
} from "./tools/generate-secret.js";
import {
  OptimizeImageInputSchema,
  runOptimizeImage,
} from "./tools/optimize-image.js";
import {
  RemoveBackgroundInputSchema,
  runRemoveBackground,
} from "./tools/remove-background.js";

const GenerateSecretOutputSchema = z.object({
  kind: z.enum(["uuid-v7", "uuid-v4", "api-key", "password"]),
  count: z.number(),
  values: z.array(z.string()),
  entropyBits: z.number(),
});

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

export interface CreateServerOptions {
  version: string;
  allowedRoots: string[];
  modelDir?: string;
}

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
    "generate_secret",
    {
      title: "Generate Secret / UUID v7",
      description:
        "Generate RFC 9562 UUID v7 (sortable), UUID v4, prefixed API keys, or CSPRNG passwords locally via Node crypto.",
      inputSchema: GenerateSecretInputSchema,
      outputSchema: GenerateSecretOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const result = runGenerateSecret(args);
        return {
          content: [
            {
              type: "text",
              text: result.values.join("\n"),
            },
          ],
          structuredContent: {
            kind: result.kind,
            count: result.count,
            values: result.values,
            entropyBits: result.entropyBits,
          },
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error("generate_secret failed", { message });
        return {
          isError: true,
          content: [{ type: "text", text: `generate_secret error: ${message}` }],
        };
      }
    },
  );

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
        "Remove image backgrounds 100% locally using cached ONNX models (IS-Net, ORMBG, MODNet) via onnxruntime-node. Writes '<stem>-cutout.png' by default with optional edge trim, feathering, or solid hex backdrop.",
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
          `Engine: ${result.engine} (${result.modelId}, ${result.fromCache ? "cached" : "downloaded & SHA-256 verified"})`,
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

  return server;
}
