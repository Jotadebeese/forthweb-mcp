---
name: forthweb
description: Local-first media optimization and cryptographic secret generation via ForthWeb MCP (`optimize_image`, `generate_secret`). Use whenever optimizing web assets (PNG/JPEG/WebP/AVIF resizing or compression) or generating UUID v7, UUID v4, API keys, or secure passwords locally without uploading files.
---

# ForthWeb Local Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc one-off image scripts or guessing compression flags:

1. **`optimize_image`**: Pass local `inputPath` + optional `outputPath`. Defaults to WebP (`quality: 82`), strips metadata safely after EXIF orientation, and writes a sibling output file without overwriting unless `overwrite: true` is passed.
2. **`generate_secret`**: Generate RFC 9562 `uuid-v7`, `uuid-v4`, prefixed `api-key`, or `password` locally using `node:crypto`.
