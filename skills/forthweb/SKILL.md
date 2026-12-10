---
name: forthweb
description: Local-first media optimization and AI background removal via ForthWeb MCP (`optimize_image`, `remove_background`). Use whenever compressing/resizing web assets (WebP/AVIF/JPEG/PNG) or cutting out image backgrounds locally using built-in ONNX models or a custom local `.onnx` model without uploading files.
---

# ForthWeb Local Media Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc image scripts or installing Python/PyTorch environments:

## Tools

1. **`optimize_image`**
   - Pass local file paths (`inputPath`, optional `outputPath`), never base64 blobs.
   - Prefer `format: "webp"` or `"avif"` for web hero/gallery assets, with `quality: 82` (default) and `maxWidth` / `maxHeight` capped to the rendered layout size.
   - Defaults to **non-destructive** sibling output (`hero.png` -> `hero.webp`). Only pass `overwrite: true` if the user explicitly asks to replace an existing file in place.

2. **`remove_background`**
   - Runs 100% locally via `onnxruntime-node` using SHA-256-verified cached models (`general` IS-Net default, `studio` ORMBG for soft edges, `portrait` MODNet for headshots).
   - **Bring Your Own Model (BYOM):** Pass a local `.onnx` file in `modelPath` (with optional `inputSize` and `normalization`: `"imagenet"` for BiRefNet/RMBG-2.0/U2-Net, `"unit"`, `"signed"`, or `"isnet"`).
   - Defaults to transparent PNG at `<stem>-cutout.png`. Use `edgeTrim` (`-1` or `-2`) if faint background halos remain, or `background: "#eeeeee"` / `"#ffffff"` for opaque studio cutouts.

## Reference Resource & Prompts
- Read `forthweb://guide` for exact flags and normalization presets, or invoke the `optimize-assets` / `cutout-image` MCP prompts.
