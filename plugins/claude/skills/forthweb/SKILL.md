---
name: forthweb
description: Local-first media optimization and AI background removal via ForthWeb MCP (`optimize_image`, `remove_background`). Use whenever compressing/resizing web assets (WebP/AVIF/JPEG/PNG) or cutting out image backgrounds locally using built-in ONNX models or a custom local `.onnx` model without uploading files.
---

# ForthWeb Local Media Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc scripts or installing Python/`rembg`:

1. **`optimize_image`**: Compress/resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is passed.
2. **`remove_background`**: Cut out backgrounds locally via ONNX (`general` IS-Net, `studio` ORMBG, `portrait` MODNet, or a local `.onnx` via `modelPath` + `normalization`), writing `<stem>-cutout.png` with optional `edgeTrim`, `feather`, or solid `background`.
3. Read `forthweb://guide` when you need exact BYOM presets or flags.
