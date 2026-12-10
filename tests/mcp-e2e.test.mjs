import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import sharp from "sharp";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_ENTRY = path.join(ROOT_DIR, "dist", "index.js");

async function createTempWorkspace() {
  return fs.mkdtemp(path.join(os.tmpdir(), "forthweb-mcp-e2e-"));
}

async function createSyntheticPng(filePath) {
  const width = 256;
  const height = 256;
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      raw[idx] = x;
      raw[idx + 1] = y;
      raw[idx + 2] = (x ^ y) & 0xff;
      raw[idx + 3] = 255;
    }
  }

  await sharp(raw, {
    raw: { width, height, channels: 4 },
  })
    .png({ compressionLevel: 0 })
    .toFile(filePath);
}

test("mcp stdio E2E: tools, guide resource, prompts, image optimization, and BYOM security", async () => {
  const tmpDir = await createTempWorkspace();
  const outsideDir = await createTempWorkspace();

  const client = new Client(
    { name: "forthweb-mcp-test-client", version: "0.1.0" },
    { capabilities: {} },
  );

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_ENTRY, "--root", tmpDir],
    stderr: "pipe",
  });

  try {
    await client.connect(transport);

    // 1. Tools: only focused media tools (no generate_secret)
    const listResult = await client.listTools();
    const toolNames = listResult.tools.map((t) => t.name);
    assert.equal(toolNames.includes("optimize_image"), true);
    assert.equal(toolNames.includes("remove_background"), true);
    assert.equal(toolNames.includes("compress_video"), true);
    assert.equal(toolNames.includes("generate_secret"), false);

    // 2. Resource: forthweb://guide
    const resourcesRes = await client.listResources();
    assert.equal(
      resourcesRes.resources.some((r) => r.uri === "forthweb://guide"),
      true,
    );
    const guideRes = await client.readResource({ uri: "forthweb://guide" });
    assert.match(guideRes.contents[0].text, /ForthWeb MCP Usage Guide/);
    assert.match(guideRes.contents[0].text, /Bring Your Own Model/);
    assert.match(guideRes.contents[0].text, /compress_video/);

    // 3. Prompts: optimize-assets, cutout-image, compress-video
    const promptsRes = await client.listPrompts();
    const promptNames = promptsRes.prompts.map((p) => p.name);
    assert.equal(promptNames.includes("optimize-assets"), true);
    assert.equal(promptNames.includes("cutout-image"), true);
    assert.equal(promptNames.includes("compress-video"), true);

    const optPrompt = await client.getPrompt({
      name: "optimize-assets",
      arguments: { targetPath: "./public", format: "avif", maxWidth: "1200" },
    });
    assert.match(optPrompt.messages[0].content.text, /optimize_image/);

    // 4. optimize_image: PNG -> WebP smaller file, non-destructive default
    const sourcePng = path.join(tmpDir, "hero.png");
    await createSyntheticPng(sourcePng);

    const optRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: sourcePng, format: "webp", quality: 75 },
    });
    assert.notEqual(optRes.isError, true);

    const expectedWebp = path.join(tmpDir, "hero.webp");
    assert.equal(
      optRes.structuredContent.outputPath.toLowerCase(),
      expectedWebp.toLowerCase(),
    );
    assert.equal(
      optRes.structuredContent.afterBytes < optRes.structuredContent.beforeBytes,
      true,
    );
    const outStat = await fs.stat(expectedWebp);
    assert.equal(outStat.size, optRes.structuredContent.afterBytes);

    // 5. Re-running without overwrite=true must refuse overwriting existing hero.webp
    const clashRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: sourcePng, format: "webp" },
    });
    assert.equal(clashRes.isError, true);

    // 6. Re-running with overwrite=true succeeds
    const overwriteRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: sourcePng, format: "webp", overwrite: true },
    });
    assert.notEqual(overwriteRes.isError, true);

    // 7. Path outside --root must be rejected for both optimize_image and remove_background
    const outsidePng = path.join(outsideDir, "secret.png");
    await createSyntheticPng(outsidePng);
    const escapedRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: outsidePng, format: "webp" },
    });
    assert.equal(escapedRes.isError, true);

    const escapedBgRes = await client.callTool({
      name: "remove_background",
      arguments: { inputPath: outsidePng },
    });
    assert.equal(escapedBgRes.isError, true);

    const escapedVidRes = await client.callTool({
      name: "compress_video",
      arguments: { inputPath: path.join(outsideDir, "clip.mp4") },
    });
    assert.equal(escapedVidRes.isError, true);

    // 8. BYOM modelPath guardrails: reject remote URLs & non-.onnx extensions
    const remoteModelRes = await client.callTool({
      name: "remove_background",
      arguments: {
        inputPath: sourcePng,
        modelPath: "https://example.com/malicious.onnx",
      },
    });
    assert.equal(remoteModelRes.isError, true);

    const badExtRes = await client.callTool({
      name: "remove_background",
      arguments: {
        inputPath: sourcePng,
        modelPath: path.join(tmpDir, "weights.bin"),
      },
    });
    assert.equal(badExtRes.isError, true);
  } finally {
    await transport.close().catch(() => undefined);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(outsideDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
