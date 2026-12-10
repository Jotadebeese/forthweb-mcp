import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  buildFfmpegArgs,
  buildScaleFilter,
  computeTargetVideoBitrateKbps,
  qualityToCrf,
  resolveFfmpegBinary,
  runCompressVideo,
} from "../dist/compress-video.js";

const execFileAsync = promisify(execFile);

test("qualityToCrf maps quality 1-100 across MP4 and WebM cleanly", () => {
  assert.equal(qualityToCrf(75, "mp4"), 23);
  assert.equal(qualityToCrf(100, "mp4"), 18);
  assert.equal(qualityToCrf(1, "mp4"), 36);

  assert.equal(qualityToCrf(75, "webm"), 26);
  assert.equal(qualityToCrf(100, "webm"), 20);
  assert.equal(qualityToCrf(1, "webm"), 44);
});

test("computeTargetVideoBitrateKbps accounts for container headroom, audio, and 150kbps floor", () => {
  const high = computeTargetVideoBitrateKbps({
    targetSizeMb: 5,
    durationSec: 20,
    hasAudio: true,
    audioBitrateKbps: 128,
  });
  assert.ok(high > 1800 && high < 2000);

  const floor = computeTargetVideoBitrateKbps({
    targetSizeMb: 0.1,
    durationSec: 600,
    hasAudio: true,
  });
  assert.equal(floor, 150);
});

test("buildScaleFilter enforces even dimensions and aspect-preserving downscale", () => {
  assert.equal(buildScaleFilter(), "scale=trunc(iw/2)*2:trunc(ih/2)*2");
  const capped = buildScaleFilter(1080);
  assert.match(capped, /min\(1080,iw\)/);
  assert.match(capped, /force_original_aspect_ratio=decrease/);
  assert.match(capped, /trunc\(iw\/2\)\*2:trunc\(ih\/2\)\*2/);
});

test("buildFfmpegArgs constructs safe MP4 faststart, WebM VP9, target-size, and trim arguments", () => {
  const mp4Args = buildFfmpegArgs({
    inputPath: "in.mov",
    tmpOutputPath: "out.tmp.mp4",
    format: "mp4",
    mode: "quality",
    quality: 75,
    maxDimension: 1280,
    fps: 30,
    startSec: 1.5,
    endSec: 6.5,
    stripAudio: false,
  });

  assert.equal(mp4Args.indexOf("-ss") < mp4Args.indexOf("-i"), true);
  assert.ok(mp4Args.includes("-t"));
  assert.equal(mp4Args[mp4Args.indexOf("-t") + 1], "5.000");
  assert.ok(mp4Args.includes("libx264"));
  assert.ok(mp4Args.includes("+faststart"));
  assert.ok(mp4Args.includes("aac"));

  const webmArgs = buildFfmpegArgs({
    inputPath: "in.mov",
    tmpOutputPath: "out.tmp.webm",
    format: "webm",
    mode: "target-size",
    quality: 75,
    videoBitrateKbps: 1200,
    stripAudio: true,
  });

  assert.ok(webmArgs.includes("libvpx-vp9"));
  assert.equal(webmArgs[webmArgs.indexOf("-b:v") + 1], "1200k");
  assert.ok(webmArgs.includes("-an"));
});

test("live ffmpeg integration: compresses and trims synthetic MP4 clip and enforces non-overwrite", async (t) => {
  let ffmpegBin;
  try {
    ffmpegBin = await resolveFfmpegBinary();
  } catch {
    t.skip("ffmpeg not installed on host");
    return;
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "forthweb-video-e2e-"));
  const sourceClip = path.join(tmpDir, "sample.mp4");

  try {
    await execFileAsync(ffmpegBin, [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=2:size=320x240:rate=30",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      sourceClip,
    ]);

    const progressUpdates = [];
    const result = await runCompressVideo(
      {
        inputPath: sourceClip,
        format: "mp4",
        mode: "quality",
        quality: 75,
        maxDimension: 240,
        startSec: 0.2,
        endSec: 1.4,
        stripAudio: true,
      },
      [tmpDir],
      {
        onProgress: (ev) => progressUpdates.push(ev),
      },
    );

    const expectedOut = path.join(tmpDir, "sample-compressed.mp4");
    const canonicalExpectedOut = await fs.realpath(expectedOut);
    assert.equal(result.outputPath.toLowerCase(), canonicalExpectedOut.toLowerCase());
    assert.equal(result.width <= 240 && result.width % 2 === 0, true);
    assert.equal(result.height <= 240 && result.height % 2 === 0, true);
    assert.equal(result.durationSec >= 0.9 && result.durationSec <= 1.6, true);
    assert.equal(result.stripAudio, true);
    assert.ok(result.afterBytes > 0);
    assert.ok(progressUpdates.length >= 1);

    // Re-running without overwrite=true must refuse overwriting sample-compressed.mp4
    await assert.rejects(
      runCompressVideo(
        {
          inputPath: sourceClip,
          format: "mp4",
        },
        [tmpDir],
      ),
      /already exists/,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
