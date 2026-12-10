---
name: forthweb
description: Local-first media optimization and cryptographic secret generation via ForthWeb MCP (`optimize_image`, `generate_secret`). Use whenever optimizing web assets or generating UUID v7, UUID v4, API keys, or secure passwords locally without uploading files.
---

# ForthWeb Local Toolkit

Use the `forthweb` MCP server tools directly for local image optimization and secret generation:

1. **`optimize_image`**: Compress and resize local images (`webp`, `avif`, `jpeg`, `png`) via `sharp`, writing a non-destructive sibling file unless `overwrite: true` is explicitly required.
2. **`generate_secret`**: Generate RFC 9562 `uuid-v7`, `uuid-v4`, prefixed `api-key`, or `password` using `node:crypto` CSPRNG.
