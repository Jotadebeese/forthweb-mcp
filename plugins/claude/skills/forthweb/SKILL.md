---
name: forthweb
description: Local-first media optimization, AI background removal, and video compression via ForthWeb MCP (`optimize_image`, `remove_background`, `compress_video`). Use whenever compressing/resizing web images, cutting out image backgrounds locally with ONNX/BYOM, or compressing/trimming videos for web delivery without uploading files.
---

# ForthWeb Local Media Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc scripts, guessing ffmpeg flags, or installing Python/`rembg`:

1. **`optimize_image`**: Compress/resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is passed.
2. **`remove_background`**: Cut out backgrounds locally via ONNX (`general` IS-Net, `studio` ORMBG, `portrait` MODNet, or a local `.onnx` via `modelPath` + `normalization`), writing `<stem>-cutout.png`.
3. **`compress_video`**: Compress, resize, and trim MP4/WebM locally via `ffmpeg` (`quality`, `target-size`, `bitrate`, `startSec`/`endSec`, `maxDimension`, `stripAudio`), writing `<stem>-compressed.<ext>`.
4. Read `forthweb://guide` for exact flags and BYOM presets.
