---
name: forthweb
description: Local-first media optimization, AI background removal, and video compression via ForthWeb MCP (`optimize_image`, `remove_background`, `compress_video`). Use whenever compressing/resizing web images, cutting out image backgrounds locally with ONNX/BYOM, or compressing/trimming videos for web delivery without uploading files.
---

# ForthWeb Local Media Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc scripts, guessing ffmpeg flags, or installing Python/PyTorch environments:

## Tools

1. **`optimize_image`**
   - Pass local file paths (`inputPath`, optional `outputPath`), never base64 blobs.
   - Prefer `format: "webp"` or `"avif"` for web assets, with `quality: 82` (default) and `maxWidth` / `maxHeight` capped to layout dimensions.
   - Defaults to **non-destructive** sibling output (`hero.png` -> `hero.webp`). Only pass `overwrite: true` if explicitly requested.

2. **`remove_background`**
   - Runs 100% locally via `onnxruntime-node` using SHA-256-verified cached models (`general` IS-Net default, `studio` ORMBG for soft edges, `portrait` MODNet for headshots).
   - **Bring Your Own Model (BYOM):** Pass a local `.onnx` file in `modelPath` (with optional `inputSize` and `normalization`: `"imagenet"` for BiRefNet/RMBG-2.0/U2-Net, `"unit"`, `"signed"`, or `"isnet"`).
   - Defaults to transparent PNG at `<stem>-cutout.png`. Use `edgeTrim` (`-1` or `-2`) if faint background halos remain.

3. **`compress_video`**
   - Wraps local `ffmpeg` (`PATH` or `FFMPEG_PATH`) cleanly to produce web-ready H.264 `+faststart` MP4 or VP9 WebM (`<stem>-compressed.<ext>` by default).
   - Use `mode: "target-size"` with `targetSizeMb` when hitting a hard upload limit, or `mode: "quality"` (default `75`) with optional `maxDimension`, `fps`, `startSec`/`endSec`, and `stripAudio`.

## Reference Resource & Prompts
- Read `forthweb://guide` for exact flags and BYOM presets, or use `optimize-assets`, `cutout-image`, and `compress-video` MCP prompts.
