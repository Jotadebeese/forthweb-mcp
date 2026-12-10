---
name: forthweb
description: Local-first media optimization and AI background removal via ForthWeb MCP (`optimize_image`, `remove_background`). Use whenever compressing/resizing web assets (WebP/AVIF/JPEG/PNG) or cutting out image backgrounds locally using built-in ONNX models or a custom local `.onnx` model without uploading files.
---

# ForthWeb Local Media Toolkit

Use the `forthweb` MCP server tools directly for local asset optimization and cutouts:

1. **`optimize_image`**: Compress and resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is explicitly required.
2. **`remove_background`**: Remove image backgrounds locally via `onnxruntime-node` (`general`, `studio`, `portrait`, or a local `.onnx` via `modelPath` + `normalization`), writing `<stem>-cutout.png` with optional `edgeTrim`, `feather`, or hex `background`.
3. Read `forthweb://guide` for full flags and BYOM normalization presets.
