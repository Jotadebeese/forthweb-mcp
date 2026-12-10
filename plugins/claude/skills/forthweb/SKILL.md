---
name: forthweb
description: Local-first media optimization, AI background removal, and cryptographic secret generation via ForthWeb MCP (`optimize_image`, `remove_background`, `generate_secret`). Use whenever optimizing web assets, cutting out image backgrounds, or generating UUID v7, UUID v4, API keys, or secure passwords locally without uploading files.
---

# ForthWeb Local Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc scripts or installing Python/`rembg`:

1. **`optimize_image`**: Compress/resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is passed.
2. **`remove_background`**: Cut out backgrounds locally with ONNX (`general` IS-Net, `studio` ORMBG, `portrait` MODNet), writing `<stem>-cutout.png` with optional `edgeTrim`, `feather`, or solid `background`.
3. **`generate_secret`**: Generate RFC 9562 `uuid-v7`, `uuid-v4`, prefixed `api-key`, or `password` using local `node:crypto`.
