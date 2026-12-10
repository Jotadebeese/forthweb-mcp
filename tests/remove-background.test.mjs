import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { BG_ENGINES, ensureModelFile } from "../dist/model-cache.js";
import {
  applyAlphaMaskToRgba,
  computeModelInputDimensions,
  featherAlpha,
  morphologicalEdgeTrim,
  parseHexColor,
  resolveEffectiveModelSpec,
  rgbBufferToNchwFloat32,
  tensorOutputToAlphaUint8,
  upscaleAlphaMask,
} from "../dist/remove-background.js";

test("computeModelInputDimensions respects fixed and 32-divisible shortest-edge specs", () => {
  assert.deepEqual(computeModelInputDimensions(1920, 1080, BG_ENGINES.general), {
    width: 1024,
    height: 1024,
  });
  assert.deepEqual(computeModelInputDimensions(800, 1200, BG_ENGINES.studio), {
    width: 1024,
    height: 1024,
  });

  const portraitDims = computeModelInputDimensions(1000, 1500, BG_ENGINES.portrait);
  assert.equal(portraitDims.width, 512);
  assert.equal(portraitDims.height % 32, 0);
  assert.equal(portraitDims.height, 768);
});

test("rgbBufferToNchwFloat32 produces exact normalized NCHW planes per engine", () => {
  const rgb = new Uint8Array([0, 128, 255, 255, 0, 128]); // 2x1 pixels

  const isnet = rgbBufferToNchwFloat32(rgb, 2, 1, BG_ENGINES.general);
  assert.ok(Math.abs(isnet[0] - -0.5) < 1e-6); // R[0] = (0 - 128)/256
  assert.ok(Math.abs(isnet[1] - (255 - 128) / 256) < 1e-6); // R[1]
  assert.ok(Math.abs(isnet[2] - 0) < 1e-6); // G[0] = (128 - 128)/256
  assert.ok(Math.abs(isnet[4] - (255 - 128) / 256) < 1e-6); // B[0]

  const ormbg = rgbBufferToNchwFloat32(rgb, 2, 1, BG_ENGINES.studio);
  assert.ok(Math.abs(ormbg[0] - 0) < 1e-6);
  assert.ok(Math.abs(ormbg[1] - 1) < 1e-6);

  const modnet = rgbBufferToNchwFloat32(rgb, 2, 1, BG_ENGINES.portrait);
  assert.ok(Math.abs(modnet[0] - -1) < 1e-6); // R[0] = (0 - 0.5)/0.5
  assert.ok(Math.abs(modnet[1] - 1) < 1e-6); // R[1] = (1 - 0.5)/0.5
});

test("resolveEffectiveModelSpec supports BYOM inputSize and imagenet normalization overrides", () => {
  const customSpec = resolveEffectiveModelSpec("portrait", {
    inputSize: 1024,
    normalization: "imagenet",
  });
  assert.equal(customSpec.preprocess.mode, "fixed");
  assert.deepEqual(computeModelInputDimensions(400, 600, customSpec), {
    width: 1024,
    height: 1024,
  });

  const rgb = new Uint8Array([255, 0, 128]);
  const tensor = rgbBufferToNchwFloat32(rgb, 1, 1, customSpec);
  assert.ok(Math.abs(tensor[0] - (1 - 0.485) / 0.229) < 1e-5); // R
  assert.ok(Math.abs(tensor[1] - (0 - 0.456) / 0.224) < 1e-5); // G
  assert.ok(Math.abs(tensor[2] - (128 / 255 - 0.406) / 0.225) < 1e-5); // B
});

test("tensorOutputToAlphaUint8 handles both probabilities and raw logits", () => {
  const probs = new Float32Array([0, 0.5, 1]);
  assert.deepEqual([...tensorOutputToAlphaUint8(probs)], [0, 128, 255]);

  const logits = new Float32Array([-10, 0, 10]);
  const alpha = tensorOutputToAlphaUint8(logits);
  assert.equal(alpha[0], 0);
  assert.equal(alpha[1], 128);
  assert.equal(alpha[2], 255);
});

test("morphologicalEdgeTrim and featherAlpha refine binary alpha masks", () => {
  // 7x7 mask with a 5x5 solid square in the center
  const w = 7;
  const h = 7;
  const mask = new Uint8Array(w * h);
  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 5; x++) {
      mask[y * w + x] = 255;
    }
  }

  const eroded = morphologicalEdgeTrim(mask, w, h, -1);
  assert.equal(eroded[1 * w + 1], 0); // border pixel eroded
  assert.equal(eroded[3 * w + 3], 255); // interior preserved

  const dilated = morphologicalEdgeTrim(mask, w, h, 1);
  assert.equal(dilated[0 * w + 3], 255); // expanded outward

  const feathered = featherAlpha(mask, w, h, 1);
  assert.equal(feathered[0 * w + 3] > 0 && feathered[0 * w + 3] < 255, true);
});

test("applyAlphaMaskToRgba composites transparent and hex backdrops cleanly", () => {
  const rgb = new Uint8Array([200, 100, 0, 200, 100, 0]);
  const alpha = new Uint8Array([255, 0]);

  const transparent = applyAlphaMaskToRgba(rgb, alpha, 2, 1, "transparent");
  assert.equal(transparent[3], 255);
  assert.equal(transparent[7], 0);

  assert.deepEqual(parseHexColor("#abc"), { r: 0xaa, g: 0xbb, b: 0xcc });
  assert.throws(() => parseHexColor("not-a-color"));

  const onWhite = applyAlphaMaskToRgba(rgb, alpha, 2, 1, "#ffffff");
  assert.deepEqual([...onWhite.subarray(0, 4)], [200, 100, 0, 255]);
  assert.deepEqual([...onWhite.subarray(4, 8)], [255, 255, 255, 255]);
});

test("upscaleAlphaMask keeps 1-channel grayscale dimensions during sharp resize", async () => {
  const small = new Uint8Array(64 * 64).fill(0);
  // Paint bottom half solid opaque so row-stride distortion would show immediately.
  for (let y = 32; y < 64; y++) {
    small.fill(255, y * 64, (y + 1) * 64);
  }

  const upscaled = await upscaleAlphaMask(small, 64, 64, 160, 100);
  assert.equal(upscaled.length, 160 * 100);
  assert.equal(upscaled[10 * 160 + 80], 0);
  assert.equal(upscaled[85 * 160 + 80], 255);
});

test("ensureModelFile streams download with progress, caches by SHA-256, and rejects corrupt checksums", async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), "forthweb-model-cache-"));
  const payload = crypto.randomBytes(128 * 1024);
  const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");

  let requestCount = 0;
  const server = http.createServer((_req, res) => {
    requestCount++;
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(payload.length),
    });
    res.end(payload);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/model.onnx`;

  try {
    const progressEvents = [];
    const first = await ensureModelFile("portrait", {
      cacheDirOverride: cacheDir,
      urlOverride: baseUrl,
      expectedSha256Override: expectedSha,
      onProgress: (ev) => progressEvents.push(ev),
    });

    assert.equal(first.fromCache, false);
    assert.equal(requestCount, 1);
    assert.ok(progressEvents.length >= 1);
    assert.equal(progressEvents.at(-1).loaded, payload.length);

    // Second call must hit local cache without HTTP request
    const second = await ensureModelFile("portrait", {
      cacheDirOverride: cacheDir,
      urlOverride: baseUrl,
      expectedSha256Override: expectedSha,
    });
    assert.equal(second.fromCache, true);
    assert.equal(requestCount, 1);

    // Mismatched SHA-256 must delete stale cache, fail download, and leave no .tmp files
    await assert.rejects(
      ensureModelFile("portrait", {
        cacheDirOverride: cacheDir,
        urlOverride: baseUrl,
        expectedSha256Override: "0".repeat(64),
      }),
      /SHA-256 verification failed/,
    );
    const entries = await fs.readdir(cacheDir);
    assert.equal(
      entries.some((f) => f.endsWith(".tmp")),
      false,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});
