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

test("mcp stdio E2E: lists tools, generates secrets, optimizes image, enforces non-overwrite and root sandbox", async () => {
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

    const listResult = await client.listTools();
    const toolNames = listResult.tools.map((t) => t.name);
    assert.equal(toolNames.includes("generate_secret"), true);
    assert.equal(toolNames.includes("optimize_image"), true);
    assert.equal(toolNames.includes("remove_background"), true);

    // 1. generate_secret: UUID v7, API key, password
    const uuidRes = await client.callTool({
      name: "generate_secret",
      arguments: { kind: "uuid-v7", count: 3 },
    });
    assert.notEqual(uuidRes.isError, true);
    assert.equal(uuidRes.structuredContent.count, 3);
    for (const id of uuidRes.structuredContent.values) {
      assert.match(
        id,
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }

    const keyRes = await client.callTool({
      name: "generate_secret",
      arguments: { kind: "api-key", prefix: "fw_test_", encoding: "hex", byteLength: 16 },
    });
    assert.notEqual(keyRes.isError, true);
    assert.match(keyRes.structuredContent.values[0], /^fw_test_[0-9a-f]{32}$/);

    const pwRes = await client.callTool({
      name: "generate_secret",
      arguments: { kind: "password", length: 20 },
    });
    assert.notEqual(pwRes.isError, true);
    assert.equal(pwRes.structuredContent.values[0].length, 20);

    // 2. optimize_image: PNG -> WebP smaller file, non-destructive default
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
    assert.equal(optRes.structuredContent.afterBytes < optRes.structuredContent.beforeBytes, true);
    const outStat = await fs.stat(expectedWebp);
    assert.equal(outStat.size, optRes.structuredContent.afterBytes);

    // 3. Re-running without overwrite=true must refuse overwriting existing hero.webp
    const clashRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: sourcePng, format: "webp" },
    });
    assert.equal(clashRes.isError, true);

    // 4. Re-running with overwrite=true succeeds
    const overwriteRes = await client.callTool({
      name: "optimize_image",
      arguments: { inputPath: sourcePng, format: "webp", overwrite: true },
    });
    assert.notEqual(overwriteRes.isError, true);

    // 5. Path outside --root must be rejected for both optimize_image and remove_background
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
  } finally {
    await transport.close().catch(() => undefined);
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(outsideDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
