---
name: forthweb
description: Local-first media optimization, AI background removal, and video compression via ForthWeb MCP (`optimize_image`, `remove_background`, `compress_video`). Use whenever compressing/resizing web images, cutting out image backgrounds locally with ONNX/BYOM, or compressing/trimming videos for web delivery without uploading files.
---

# ForthWeb Local Media Toolkit

Use the `forthweb` MCP server tools directly for local asset optimization, cutouts, and video compression:

1. **`optimize_image`**: Compress and resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is explicitly required.
2. **`remove_background`**: Remove image backgrounds locally via `onnxruntime-node` (`general`, `studio`, `portrait`, or a local `.onnx` via `modelPath` + `normalization`), writing `<stem>-cutout.png`.
3. **`compress_video`**: Compress, resize, and trim MP4/WebM locally via `ffmpeg` (`quality`, `target-size`, `bitrate`, `startSec`/`endSec`, `maxDimension`, `stripAudio`), writing `<stem>-compressed.<ext>`.
4. Read `forthweb://guide` for full flags and BYOM normalization presets.
