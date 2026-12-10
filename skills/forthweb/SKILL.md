---
name: forthweb
description: Local-first media optimization and cryptographic secret generation via ForthWeb MCP (`optimize_image`, `generate_secret`). Use whenever optimizing web assets (PNG/JPEG/WebP/AVIF resizing or compression) or generating UUID v7, UUID v4, API keys, or secure passwords locally without uploading files.
---

# ForthWeb Local Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc one-off image scripts or guessing ImageMagick/ffmpeg flags:

## Tools

1. **`optimize_image`**
   - Pass local file paths (`inputPath`, optional `outputPath`), never base64 blobs.
   - Prefer `format: "webp"` or `"avif"` for web hero/gallery assets, with `quality: 82` (default) and `maxWidth` / `maxHeight` capped to the rendered layout size.
   - Defaults to **non-destructive** sibling output (`hero.png` -> `hero.webp`). Only pass `overwrite: true` if the user explicitly asks to replace an existing file in place.
   - Report the structured `beforeBytes`, `afterBytes`, `savedPercent`, and `outputPath` back to the user.

2. **`generate_secret`**
   - Use `kind: "uuid-v7"` for time-ordered database/event IDs, `"uuid-v4"` for random IDs, `"api-key"` (with an optional `prefix` like `fw_live_`) for tokens, and `"password"` for human-usable credentials.
   - Everything runs via local `node:crypto` CSPRNG; nothing leaves the machine.
